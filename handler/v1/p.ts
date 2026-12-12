import fs from 'fs';
import path from 'path';
import { Readable } from 'stream';
import sizeOfImage from 'buffer-image-size';
import { Buffer } from 'node:buffer';
import event from '../../events.ts';
import {
    type rebuttal,
    type rebuttalSocket,
} from '../../types.ts';
import {
    type AccountStorage,
} from '../../storage/types.ts';
import { type v1_cts_packet } from '../../protocol/iface/v1/client_to_server.iface.ts';
import { v4 as uuidv4 } from 'uuid';
import type { UserUUID, v1_shared_message_real, v1_shared_upload } from '../../protocol/iface/v1/shared.iface.ts';
import {
    build_otpauth_uri,
    generate_totp_secret,
    verify_totp_code,
} from '../../totp.ts';
import { checker } from '../../protocol/checker.ts';

function resolve_user_upload_file(user_id: UserUUID, raw_path: string): string | null {
    const user_dir = path.resolve('./uploads', user_id);
    const prefix = `/uploads/${user_id}/`;
    if (!raw_path.startsWith(prefix)) {
        return null;
    }
    const file_name = raw_path.slice(prefix.length);
    if (!file_name || file_name.includes('/') || file_name.includes('\\') || file_name === '.' || file_name === '..') {
        return null;
    }
    const candidate = path.resolve(user_dir, file_name);
    if (!candidate.startsWith(user_dir + path.sep)) {
        return null;
    }
    return candidate;
}

function resolve_any_upload_file(raw_path: string): string | null {
    const match = /^\/uploads\/([^/\\]+)\/([^/\\]+)$/.exec(raw_path);
    if (!match) {
        return null;
    }
    const [, owner_id, file_name] = match;
    if (owner_id === '.' || owner_id === '..' || file_name === '.' || file_name === '..') {
        return null;
    }
    return resolve_user_upload_file(owner_id, raw_path);
}


async function list_user_uploads(user_id: UserUUID): Promise<v1_shared_upload[]> {
    const user_dir = path.join('./uploads', user_id);
    if (!fs.existsSync(user_dir)) {
        return [];
    }
    const entries = await fs.promises.readdir(user_dir, { withFileTypes: true });
    const uploads: v1_shared_upload[] = [];
    for (const entry of entries) {
        if (!entry.isFile()) {
            continue;
        }
        const full_path = path.join(user_dir, entry.name);
        const stat = await fs.promises.stat(full_path);
        uploads.push({
            path: `/uploads/${user_id}/${entry.name}`,
            file_name: entry.name,
            user_id,
            uploaded_at: Math.floor(stat.mtimeMs),
            size: stat.size,
        });
    }
    return uploads;
}

async function delete_user_account(
    server: rebuttal,
    target_user_id: UserUUID,
    with_vengeance: boolean,
): Promise<void> {
    const devices = await server.storage.getDevicesForUser(target_user_id);
    for (const dev of devices) {
        await server.storage.removeDeviceTrust(dev.conn_uuid);
    }

    if (with_vengeance) {
        const user_upload_dir = path.join('./uploads', target_user_id);
        await fs.promises.rm(user_upload_dir, { recursive: true, force: true });

        const rooms = await server.storage.getAllRooms();
        for (const room of rooms) {
            if (room.type !== 'text') {
                continue;
            }
            const newest_segment = await server.storage.getTextRoomNewestSegment(room.id);
            let removed_any = false;
            for (let seg = 0; seg <= newest_segment; seg++) {
                const messages = await server.storage.getTextForRoom(room.id, seg);
                for (const msg of messages) {
                    if (msg.user_id === target_user_id && msg.idx !== null) {
                        await server.storage.removeMessage(room.id, msg.idx);
                        removed_any = true;
                    }
                }
            }
            if (removed_any) {
                await server.sendUpdatesMessages(room.id);
            }
        }
    }

    server.disconnectId(target_user_id);
    await event.trigger('userdelete', {
        userUuid: target_user_id,
    });
    server.disconnectId(target_user_id);
    await server.storage.removeAccount(target_user_id);
    await server.sendUpdateUsers();
}

export const protocolv1 = {
    switch_protocol: async function (
        server: rebuttal,
        socket: rebuttalSocket,
        user: AccountStorage,
    ) {
        if (socket.id === null) {
            throw new Error('logged in user without an id');
        }
        if (socket.conn_id === null) {
            throw new Error('logged in user without a conn id');
        }
        socket.peer_id = uuidv4();

        // Connection has just transfered from another protocol to v1.
        // Give them the information they'd expect to have
        socket.suppress = server.isUserSuppressed(socket.id);
        server.sendTo(socket, {
            type: 'login',
            user_id: socket.id,
            success: true,
            conn_id: socket.conn_id,
            peer_id: socket.peer_id,
        });
        const perms = await server.storage.getGroupPermissionList(user.group);
        server.sendTo(socket, {
            type: 'update_perms',
            perms: perms,
        });
        server.sendTo(socket, {
            type: 'update_groups',
            groups: await server.getGroups(),
        });
        server.sendTo(socket, {
            type: "welcome",
            context_menus: server.contextmenu,
        });
        server.sendTo(socket, {
            type: 'two_factor_status',
            enabled: (typeof user.two_factor_secret === "string" && user.two_factor_secret.length > 10),
        });
        await server.sendUpdateDevices(socket.id);
        await server.sendServerConfig(socket);
        await server.sendUpdateRooms();
        await server.sendUpdateUsers();
    },
    handle: async function (
        server: rebuttal,
        socket: rebuttalSocket,
        data: unknown,
    ) {
        if (socket.id === null) {
            throw new Error('logged in user without an id');
        }
        if (socket.conn_id == null) {
            throw new Error("logged in user without a conn_id");
        }
        if (socket.peer_id == null) {
            throw new Error("logged in user without a peer_id");
        }
        console.log(data);
        checker.v1_cts_packet.check(data);
        // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
        const packet = data as v1_cts_packet;
        switch (packet.type) {
            case 'invite':
                {
                    const uuid = uuidv4();
                    // TODO Invites from anyone outside of admin
                    if (
                        await server.storage.getAccountPermission(
                            socket.id,
                            'inviteUserAny',
                        )
                    ) {
                        await server.storage.generateSignUp(
                            packet.group_name,
                            uuid,
                        );
                        server.sendTo(socket, {
                            type: 'invite',
                            invite_code: uuid,
                        });
                    } else {
                        server.sendTo(socket, {
                            type: 'warning',
                            reason: 'Permission denied',
                        });
                    }
                }
                return;
            case 'get_messages':
                {
                    const getsegment = (packet.segment != undefined) ? packet.segment : await server.storage.getTextRoomNewestSegment(packet.room_id);
                    const returnsegment = await server.storage.getTextForRoom(
                        packet.room_id,
                        getsegment,
                    );
                    server.sendToID(socket.id, {
                        type: 'update_text',
                        room_id: packet.room_id,
                        segment: getsegment,
                        messages: returnsegment,
                    });
                }
                return;
            case 'message':
                {
                    // Send a notice that this single message has arrived.
                    const allow1 = await event.trigger('messagecreate', {
                        roomUuid: packet.room_id,
                        message: packet.message,
                    });
                    const allow2 = await event.trigger('messagesend', {
                        userUuid: socket.id,
                        userName: socket.name,
                        roomUuid: packet.room_id,
                        message: packet.message,
                    });
                    if (!allow1.cancelled && !allow2.cancelled) {
                        let fileuri: string | null = null;
                        let fileheight: number | null = null;
                        let filewidth: number | null = null;
                        if (packet.file_name && packet.raw_file) {
                            // TODO File upload before message event?
                            fs.mkdirSync(path.join('./uploads', socket.id), {
                                recursive: true,
                            });
                            const reg = /[^a-z0-9-_]/gi;
                            let outputfilename = packet.file_name;
                            outputfilename = outputfilename.replace(reg, '');
                            const uuid = uuidv4();
                            const outputuri = `/uploads/${socket.id}/${outputfilename}${uuid}`;
                            outputfilename = path.join(
                                './uploads',
                                socket.id,
                                outputfilename + uuid,
                            );

                            const buffer = Buffer.from(
                                packet.raw_file,
                                'base64',
                            );
                            try {
                                const dim = sizeOfImage(buffer);
                                console.log(dim.width, dim.height);
                                const s = new Readable();
                                s.push(buffer);
                                s.push(null);
                                s.pipe(fs.createWriteStream(outputfilename));
                                fileuri = outputuri;
                                fileheight = dim.height;
                                filewidth = dim.width;
                            } catch (e) {
                                console.log('Could not accept uploaded file');
                                console.log(e);
                            }
                        }
                        const full_message = {
                            room_id: packet.room_id,
                            idx: null,
                            user_id: socket.id,
                            user_name: '',
                            text: packet.message.text,
                            tags: packet.message.tags,
                            url: packet.message.url,
                            type: '',
                            img: fileuri,
                            width: filewidth,
                            height: fileheight
                        };
                        await server.storage.addNewMessage(
                            full_message,
                        );
                        await server.sendUpdatesMessages(packet.room_id);
                        server.sendToAllV1({
                            type: 'send_message',
                            room_id: packet.room_id,
                            message: full_message,
                        });
                    } else {
                        console.log('Message');
                    }
                }
                return;
            case 'join_room':
                {
                    // TODO Validate room exists
                    await event.trigger('userjoinroom', {
                        userUuid: socket.id,
                        userName: socket.name,
                        roomUuid: packet.room_id,
                    });
                    await server.setRoom(socket, packet.room_id);
                }
                return;
            case 'leave_room':
                {
                    if (!socket.current_room) {
                        return;
                    }
                    await event.trigger('userleaveroom', {
                        userUuid: socket.id,
                        userName: socket.name,
                        roomUuid: socket.current_room,
                    });
                    await server.setRoom(socket, null);
                }
                return;
            case 'peer_video': {
                if (!socket.current_room) {
                    return;
                }
                const target = server.getPeerSocket(packet.to);
                if (
                    target &&
                    target.current_room === socket.current_room &&
                    packet.payload !== undefined
                ) {
                    server.sendTo(target, {
                        type: 'peer_video',
                        from: socket.peer_id,
                        to: packet.to,
                        payload: packet.payload,
                    });
                }
                return;
            }
            case 'peer_device_state': {
                if (!socket.current_room) {
                    return;
                }
                if (packet.webcam !== undefined) {
                    socket.peer_device_state.webcam = packet.webcam;
                }
                if (packet.audio !== undefined) {
                    socket.peer_device_state.audio = packet.audio;
                }
                if (packet.livestream !== undefined) {
                    socket.peer_device_state.livestream = packet.livestream;
                }
                if (packet.talking !== undefined) {
                    socket.peer_device_state.talking = packet.talking;
                }
                server.syncPeerDeviceState(socket);
                return;
            }
            case 'create_room':
                {
                    if (
                        await server.storage.getAccountPermission(
                            socket.id,
                            'createRoom',
                        )
                    ) {
                        if (packet.room_type && packet.room_name && packet.position) {
                            const room_uuid = uuidv4();
                            await server.storage.createRoom({
                                type: packet.room_type,
                                name: packet.room_name,
                                id: room_uuid,
                                position: packet.position,
                            });
                            await event.trigger('roomcreate', {
                                roomUuid: room_uuid,
                            });
                            await server.sendUpdateRooms();
                        } else {
                            server.sendTo(socket, {
                                type: 'warning',
                                reason: 'Not enough info',
                            });
                        }
                    } else {
                        server.sendTo(socket, {
                            type: 'warning',
                            reason: 'Permission denied "createRoom"',
                        });
                    }
                }
                return;
            case 'update_room':
                {
                    if (
                        await server.storage.getAccountPermission(
                            socket.id,
                            'renameRoom',
                        )
                    ) {
                        if (packet.room_name && packet.room_id) {
                            const room = await server.storage.getRoomByID(
                                packet.room_id,
                            );
                            if (room) {
                                room.name = packet.room_name;
                                await server.storage.updateRoom(
                                    room,
                                );
                                await server.sendUpdateRooms();
                            }
                        } else {
                            server.sendTo(socket, {
                                type: 'warning',
                                reason: 'Not enough info',
                            });
                        }
                    } else {
                        server.sendTo(socket, {
                            type: 'warning',
                            reason: 'Permission denied "renameRoom"',
                        });
                    }
                }
                return;
            case 'update_user':
                {
                    if (
                        (await server.storage.getAccountPermission(
                            socket.id,
                            'renameUser',
                        )) ||
                        socket.id === packet.user_id
                    ) {
                        if (
                            packet.user_id &&
                            packet.user_name &&
                            packet.user_name.match(/^[a-zA-Z0-9-_ ]+$/)
                        ) {
                            const user2 = await server.storage.getAccountByID(
                                packet.user_id,
                            );
                            if (user2) {
                                user2.name = packet.user_name;
                                await server.storage.updateAccount(
                                    user2,
                                );
                                await server.sendUpdateUsers();
                            }
                        } else {
                            server.sendTo(socket, {
                                type: 'warning',
                                reason: 'Not enough info',
                            });
                        }
                    } else {
                        server.sendTo(socket, {
                            type: 'warning',
                            reason: 'Permission denied "renameUser"',
                        });
                    }
                }
                return;
            case 'remove_room':
                {
                    if (
                        await server.storage.getAccountPermission(
                            socket.id,
                            'removeRoom',
                        )
                    ) {
                        if (packet.room_id) {
                            await event.trigger('roomdelete', {
                                roomUuid: packet.room_id,
                            });
                            await server.storage.removeRoom(packet.room_id);
                            await server.sendUpdateRooms();
                        } else {
                            server.sendTo(socket, {
                                type: 'warning',
                                reason: 'Not enough info',
                            });
                        }
                    } else {
                        server.sendTo(socket, {
                            type: 'warning',
                            reason: 'Permission denied "removeRoom"',
                        });
                    }
                }
                return;
            case 'remove_user':
                {
                    if (
                        await server.storage.getAccountPermission(
                            socket.id,
                            'removeUser',
                        )
                    ) {
                        const deleteuser = packet.user_id;
                        if (deleteuser) {
                            await delete_user_account(
                                server,
                                deleteuser,
                                Boolean(packet.with_vengeance),
                            );

                        } else {
                            server.sendTo(socket, {
                                type: 'warning',
                                reason: 'Not enough info',
                            });
                        }
                    } else {
                        console.log('Failed to delete');
                        server.sendTo(socket, {
                            type: 'warning',
                            reason: 'Permission denied "removeUser"',
                        });
                    }
                }
                return;
            case 'update_message':
                {
                    if (
                        await server.storage.getAccountPermission(
                            socket.id,
                            'changeMessage',
                        )
                    ) {
                        if (
                            packet.message &&
                            packet.message.room_id != null &&
                            packet.message.idx != null

                        ) {
                            const previous_message =
                                await server.storage.getMessage(
                                    packet.message.room_id,
                                    packet.message.idx,
                                );
                            if (!previous_message) {
                                return;
                            }

                            const delta = packet.message;

                            const new_message: v1_shared_message_real = {
                                room_id: delta.room_id,
                                idx: delta.idx,
                                text: delta.text ? delta.text : previous_message.text,
                                img: delta.img ? delta.img : previous_message.img,
                                url: delta.url ? delta.url : previous_message.url,
                                height: delta.height ? delta.height : previous_message.height,
                                width: delta.width ? delta.width : previous_message.width,
                                user_id: delta.user_id ? delta.user_id : previous_message.user_id,
                                tags: delta.tags ? delta.tags : previous_message.tags,
                                type: delta.type ? delta.type : previous_message.type,
                                user_name: delta.user_name ? delta.user_name : previous_message.user_name
                            }
                            const return_event = await event.trigger('messagechange', {
                                roomUuid: packet.message.room_id,
                                newMessage: new_message,
                                oldMessage: previous_message,
                            });
                            if (!return_event.cancelled) {
                                await server.storage.updateMessage(
                                    new_message,
                                );
                                await server.sendUpdatesMessages(packet.message.room_id);
                            }
                        } else {
                            server.sendTo(socket, {
                                type: 'warning',
                                reason: 'Not enough info',
                            });
                        }
                    } else {
                        server.sendTo(socket, {
                            type: 'warning',
                            reason: 'Permission denied "changeMessage"',
                        });
                    }
                }
                return;
            case 'remove_message':
                {
                    if (
                        packet.room_id &&
                        packet.message_id !== undefined &&
                        packet.message_id !== null
                    ) {
                        const previous_message =
                            await server.storage.getMessage(
                                packet.room_id,
                                packet.message_id,
                            );
                        if (!previous_message) {
                            server.sendTo(socket, {
                                type: 'warning',
                                reason: 'Message not found',
                            });
                            return;
                        }
                        const is_own = previous_message.user_id === socket.id;
                        const can_remove_any =
                            await server.storage.getAccountPermission(
                                socket.id,
                                'removeMessage',
                            );
                        if (!is_own && !can_remove_any) {
                            server.sendTo(socket, {
                                type: 'warning',
                                reason: 'Permission denied "removeMessage"',
                            });
                            return;
                        }
                        const message = {
                            text: '*Message Removed*',
                            user_id: previous_message.user_id,
                        };
                        const return_event = await event.trigger(
                            'messagechange',
                            {
                                roomUuid: packet.room_id,
                                newMessage: message,
                                oldMessage: previous_message,
                            },
                        );
                        if (!return_event.cancelled) {
                            await server.storage.removeMessage(
                                packet.room_id,
                                packet.message_id,
                            );
                            await server.sendUpdatesMessages(packet.room_id);
                        }
                    } else {
                        server.sendTo(socket, {
                            type: 'warning',
                            reason: 'Not enough info',
                        });
                    }
                }
                return;
            case 'create_group':
                {
                    if (
                        await server.storage.getAccountPermission(
                            socket.id,
                            'setGroupPerm',
                        )
                    ) {
                        if (packet.group_name) {
                            await server.storage.createGroup(packet.group_name);
                            // TODO Reply confirmation?
                        } else {
                            server.sendTo(socket, {
                                type: 'warning',
                                reason: 'Not enough info',
                            });
                        }
                    } else {
                        server.sendTo(socket, {
                            type: 'warning',
                            reason: 'Permission denied "setGroupPerm"',
                        });
                    }
                }
                return;
            case 'update_group':
                {
                    if (
                        !(await server.storage.getAccountPermission(
                            socket.id,
                            'setGroupPerm',
                        ))
                    ) {
                        server.sendTo(socket, {
                            type: 'warning',
                            reason: 'Permission denied "setGroupPerm"',
                        });
                        return;
                    }

                    if (!packet.group_name || !Array.isArray(packet.changes)) {
                        server.sendTo(socket, {
                            type: 'warning',
                            reason: 'Not enough info',
                        });
                        return;
                    }

                    for (const change of packet.changes) {
                        if (change.add !== undefined) {
                            await server.storage.addGroupPermission(
                                packet.group_name,
                                change.add,
                            );
                        }
                        if (change.remove !== undefined) {
                            await server.storage.removeGroupPermission(
                                packet.group_name,
                                change.remove,
                            );
                        }
                    }

                    const groups = await server.getGroups();

                    server.sendToAllV1({
                        type: 'update_groups',
                        groups,
                    });

                    const updated_perms = groups[packet.group_name] ?? [];
                    for (const client of server.connections) {
                        if (client.protocol_version !== 'v1' || !client.id) continue;
                        const acc = await server.storage.getAccountByID(client.id);
                        if (acc && acc.group === packet.group_name) {
                            server.sendTo(client, {
                                type: 'update_perms',
                                perms: updated_perms,
                            });
                        }
                    }

                }
                return;

            case 'remove_group':
                {
                    if (
                        await server.storage.getAccountPermission(
                            socket.id,
                            'setGroupPerm',
                        )
                    ) {
                        if (packet.group_name) {
                            await server.storage.removeGroup(packet.group_name);
                            server.sendTo(socket, {
                                type: 'update_groups',
                                groups: await server.getGroups(),
                            });
                        } else {
                            server.sendTo(socket, {
                                type: 'warning',
                                reason: 'Not enough info',
                            });
                        }
                    } else {
                        server.sendTo(socket, {
                            type: 'warning',
                            reason: 'Permission denied "setGroupPerm"',
                        });
                    }
                }
                return;
            case 'set_user_group':
                {
                    if (
                        await server.storage.getAccountPermission(
                            socket.id,
                            'setUserGroup',
                        )
                    ) {
                        if (packet.user_id && packet.group_name) {
                            await server.storage.setAccountGroup(
                                packet.user_id,
                                packet.group_name,
                            );
                            // If the user is logged in, inform them
                            const perms =
                                await server.storage.getGroupPermissionList(
                                    packet.group_name,
                                );
                            server.sendToID(packet.user_id, {
                                type: 'update_perms',
                                perms: perms,
                            });
                            await server.sendUpdateUsers();
                        } else {
                            server.sendTo(socket, {
                                type: 'warning',
                                reason: 'Not enough info',
                            });
                        }
                    } else {
                        server.sendTo(socket, {
                            type: 'warning',
                            reason: 'Permission denied "setUserGroup"',
                        });
                    }
                }
                return;
            case 'server_mute':
                {
                    if (
                        await server.storage.getAccountPermission(
                            socket.id,
                            'suppressUser',
                        )
                    ) {
                        if (packet.user_id && typeof packet.suppress == 'boolean') {
                            server.setUserSuppressed(
                                packet.user_id,
                                packet.suppress,
                            );
                            server.sendToAllV1({
                                type: 'server_mute',
                                user_id: packet.user_id,
                                message: packet.suppress,
                            });
                        }
                    } else {
                        server.sendTo(socket, {
                            type: 'warning',
                            reason: 'Permission denied',
                        });
                    }
                }
                return;
            case 'context_option':
                {
                    if (packet.context && packet.option && packet.value) {
                        await event.trigger('usercontextmenucallback', {
                            userUuid: socket.id,
                            context: packet.context,
                            option: packet.option,
                            value: packet.value,
                            ref: socket,
                        });
                    }
                }
                return;
            case 'window_input':
                {
                    if (packet.input_id && packet.value && packet.all_inputs) {
                        await event.trigger('userwindowinputcallback', {
                            userUuid: socket.id,
                            inputId: packet.input_id,
                            value: packet.value,
                            inputValues: packet.all_inputs,
                            window_id: packet.window_id,
                            ref: socket,
                        });
                    }
                }
                return;
            case 'revoke_device':
                {
                    const trust = await server.storage.getDeviceTrust(packet.conn_id);
                    if (!trust || trust.user_id !== socket.id) {
                        server.sendTo(socket, { type: 'warning', reason: 'Device not found' });
                        return;
                    }
                    await server.storage.removeDeviceTrust(packet.conn_id);
                    server.disconnectConn(packet.conn_id);
                    await server.sendUpdateDevices(socket.id);
                }
                return;

            case 'begin_two_factor_setup':
                {
                    const user = await server.storage.getAccountByID(socket.id);
                    if (!user) {
                        return;
                    }
                    if (typeof user.two_factor_secret === "string" && user.two_factor_secret.length > 10) {
                        server.sendTo(socket, {
                            type: 'warning',
                            reason: 'Two-factor authentication is already enabled',
                        });
                        return;
                    }
                    const secret = generate_totp_secret();
                    socket.pending_2fa_secret = secret;
                    const otpauth_uri = build_otpauth_uri(
                        secret,
                        user.email,
                        server.config.servername ?? 'Rebuttal',
                    );
                    server.sendTo(socket, {
                        type: 'two_factor_setup_challenge',
                        secret,
                        otpauth_uri,
                    });
                }
                return;
            case 'confirm_two_factor_setup':
                {
                    const pending_secret = socket.pending_2fa_secret;
                    if (!pending_secret) {
                        server.sendTo(socket, {
                            type: 'warning',
                            reason: 'No pending two-factor setup',
                        });
                        return;
                    }
                    if (!verify_totp_code(pending_secret, packet.code)) {
                        server.sendTo(socket, {
                            type: 'two_factor_status',
                            enabled: false,
                        });
                        return;
                    }
                    const user = await server.storage.getAccountByID(socket.id);
                    if (!user) {
                        return;
                    }
                    user.two_factor_secret = pending_secret;
                    socket.pending_2fa_secret = null;
                    await server.storage.updateAccount(user);

                    if (socket.conn_id && socket.device) {
                        const now = Date.now();
                        const existing = await server.storage.getDeviceTrust(socket.conn_id);
                        await server.storage.updateDeviceTrust({
                            conn_uuid: socket.conn_id,
                            user_id: socket.id,
                            device: socket.device,
                            trusted_at: existing ? existing.trusted_at : now,
                            last_seen: now,
                            last_full_2fa_at: now,
                        });
                    }
                    server.sendToID(socket.id, {
                        type: 'two_factor_status',
                        enabled: true,
                    });
                    await server.sendUpdateDevices(socket.id);
                }
                return;

            case 'disable_two_factor':
                {
                    const user = await server.storage.getAccountByID(socket.id);
                    if (!user || !user.two_factor_secret) {
                        server.sendTo(socket, {
                            type: 'two_factor_status',
                            enabled: false,
                        });
                        return;
                    }
                    const authed = await server.storage.getAccountByLogin(user.email, packet.password);
                    if (!authed || !verify_totp_code(user.two_factor_secret, packet.code)) {
                        server.sendTo(socket, {
                            type: 'two_factor_status',
                            enabled: true,
                        });
                        return;
                    }
                    user.two_factor_secret = undefined;
                    await server.storage.updateAccount(user);
                    server.sendToID(socket.id, {
                        type: 'two_factor_status',
                        enabled: false,
                    });
                }
                return;
            case 'upload':
                {
                    if (!packet.file_name || !packet.raw_file) {
                        server.sendTo(socket, { type: 'warning', reason: 'Not enough info' });
                        return;
                    }
                    const clean_b64 = packet.raw_file.replace(/\s+/g, '');
                    if (
                        clean_b64.length === 0 ||
                        clean_b64.length % 4 !== 0 ||
                        !/^[A-Za-z0-9+/]+={0,2}$/.test(clean_b64)
                    ) {
                        server.sendTo(socket, { type: 'warning', reason: 'Invalid base64 upload' });
                        return;
                    }
                    const buffer = Buffer.from(clean_b64, 'base64');
                    try {
                        const dim = sizeOfImage(buffer);
                        if (!dim.width || !dim.height) {
                            server.sendTo(socket, { type: 'warning', reason: 'Invalid image upload' });
                            return;
                        }
                    } catch {
                        server.sendTo(socket, { type: 'warning', reason: 'Invalid image upload' });
                        return;
                    }
                    await fs.promises.mkdir(path.join('./uploads', socket.id), {
                        recursive: true,
                    });
                    const reg = /[^a-z0-9-_.]/gi;
                    const clean_name = path.basename(packet.file_name).replace(reg, '') || 'file';
                    const saved_name = `${uuidv4()}_${clean_name}`;
                    const disk_path = path.join('./uploads', socket.id, saved_name);
                    await fs.promises.writeFile(disk_path, buffer);

                    const uploads = await list_user_uploads(socket.id);
                    server.sendTo(socket, {
                        type: 'update_uploads',
                        user_id: socket.id,
                        uploads,
                    });

                }
                return;
            case 'list_uploads':
                {
                    const target_user_id = packet.user_id ?? socket.id;
                    if (target_user_id !== socket.id) {
                        const can_manage_uploads = await server.storage.getAccountPermission(
                            socket.id,
                            'manageUserUploads',
                        );
                        if (!can_manage_uploads) {
                            server.sendTo(socket, { type: 'warning', reason: 'Permission denied' });
                            return;
                        }
                    }
                    const uploads = await list_user_uploads(target_user_id);
                    server.sendTo(socket, {
                        type: 'update_uploads',
                        user_id: target_user_id,
                        uploads,
                    });
                }
                return;
            case 'delete_upload':
                {
                    const target_user_id = packet.user_id ?? socket.id;
                    if (target_user_id !== socket.id) {
                        const can_manage_uploads = await server.storage.getAccountPermission(
                            socket.id,
                            'manageUserUploads',
                        );
                        if (!can_manage_uploads) {
                            server.sendTo(socket, { type: 'warning', reason: 'Permission denied' });
                            return;
                        }
                    }
                    const disk_path = resolve_user_upload_file(target_user_id, packet.path);
                    if (!disk_path || !fs.existsSync(disk_path)) {
                        server.sendTo(socket, { type: 'warning', reason: 'Upload not found' });
                        return;
                    }
                    await fs.promises.unlink(disk_path);
                    const uploads = await list_user_uploads(target_user_id);
                    server.sendTo(socket, {
                        type: 'update_uploads',
                        user_id: target_user_id,
                        uploads,
                    });
                }
                return;
            case 'set_avatar':
                {
                    const user = await server.storage.getAccountByID(socket.id);
                    if (!user) {
                        return;
                    }
                    if (packet.path === null) {
                        user.avatar = undefined;
                    } else {
                        const disk_path = resolve_user_upload_file(socket.id, packet.path);
                        if (!disk_path || !fs.existsSync(disk_path)) {
                            server.sendTo(socket, { type: 'warning', reason: 'Avatar upload not found' });
                            return;
                        }
                        user.avatar = packet.path;
                    }
                    await server.storage.updateAccount(user);
                    await server.sendUpdateUsers();
                }
                return;
            case 'set_server_image':
                {
                    if (!(await server.storage.getAccountPermission(socket.id, 'serverConfig'))) {
                        server.sendTo(socket, { type: 'warning', reason: 'Permission denied' });
                        return;
                    }
                    if (packet.path !== null) {
                        const disk_path = resolve_any_upload_file(packet.path);
                        if (!disk_path || !fs.existsSync(disk_path)) {
                            server.sendTo(socket, { type: 'warning', reason: 'Server image upload not found' });
                            return;
                        }
                    }

                    server.config.serverimg = packet.path ?? '';
                    server.saveConfig();
                    server.sendUpdateServer();
                }
                return;
            case 'set_server_name':
                {
                    if (!(await server.storage.getAccountPermission(socket.id, 'serverConfig'))) {
                        server.sendTo(socket, { type: 'warning', reason: 'Permission denied' });
                        return;
                    }
                    server.config.servername = packet.name;
                    server.saveConfig();
                    server.sendUpdateServer();
                }
                return;
            case 'set_server_motd':
                {
                    if (!(await server.storage.getAccountPermission(socket.id, 'serverConfig'))) {
                        server.sendTo(socket, { type: 'warning', reason: 'Permission denied' });
                        return;
                    }
                    server.config.servermotd = packet.message;
                    server.saveConfig();
                    server.sendUpdateServer();
                }
                return;
            case 'set_gravatar_fallback':
                {
                    if (!(await server.storage.getAccountPermission(socket.id, 'serverConfig'))) {
                        server.sendTo(socket, { type: 'warning', reason: 'Permission denied' });
                        return;
                    }
                    server.config.gravatarfallback = packet.gravatar_fallback ?? undefined;
                    server.saveConfig();
                    await server.sendServerConfig();
                }
                return;
            case 'set_infinite_signup':
                {
                    if (!(await server.storage.getAccountPermission(socket.id, 'serverConfig'))) {
                        server.sendTo(socket, { type: 'warning', reason: 'Permission denied' });
                        return;
                    }
                    server.config.infinitesignup = packet.group_name ?? undefined;
                    server.saveConfig();
                    await server.sendServerConfig();
                }
                return;
            case 'set_external_address':
                {
                    if (!(await server.storage.getAccountPermission(socket.id, 'serverConfig'))) {
                        server.sendTo(socket, { type: 'warning', reason: 'Permission denied' });
                        return;
                    }
                    server.config.externaldomain = packet.external_domain;
                    server.config.externalport = packet.external_port;
                    server.saveConfig();
                    await server.sendServerConfig();
                }
                return;
            case 'set_plugin_enabled':
                {
                    if (!(await server.storage.getAccountPermission(socket.id, 'serverConfig'))) {
                        server.sendTo(socket, { type: 'warning', reason: 'Permission denied' });
                        return;
                    }
                    const next_plugins = new Set(server.pending_restart_config.plugins);
                    if (packet.enabled) {
                        next_plugins.add(packet.plugin_name);
                    } else {
                        next_plugins.delete(packet.plugin_name);
                    }
                    server.pending_restart_config.plugins = [...next_plugins];
                    server.config.plugins = [...next_plugins];
                    server.pending_restart_config.restart_required = true;
                    server.saveConfig();
                    await server.sendServerConfig();
                }
                return;
            case 'set_storage':
                {
                    if (!(await server.storage.getAccountPermission(socket.id, 'serverConfig'))) {
                        server.sendTo(socket, { type: 'warning', reason: 'Permission denied' });
                        return;
                    }
                    if (!['json', 'sqlite', 'mysql'].includes(packet.storage)) {
                        server.sendTo(socket, { type: 'warning', reason: 'Unsupported storage backend' });
                        return;
                    }
                    server.pending_restart_config.storage = packet.storage;
                    server.config.storage = packet.storage;
                    server.pending_restart_config.restart_required = true;
                    server.saveConfig();
                    await server.sendServerConfig();
                }
                return;
            case 'change_password':
                {
                    if (!packet.new_password) {
                        return;
                    }
                    const user = await server.storage.getAccountByID(socket.id);
                    if (!user) {
                        return;
                    }
                    const authed = await server.storage.getAccountByLogin(user.email, packet.old_password);
                    if (!authed) {
                        return;
                    }
                    const has_2fa =
                        typeof user.two_factor_secret === 'string' && user.two_factor_secret.length > 10;
                    if (has_2fa && (!packet.code || !verify_totp_code(user.two_factor_secret!, packet.code))) {
                        return;
                    }
                    await server.storage.setAccountPassword(socket.id, packet.new_password);
                }
                return;

            case 'delete_account':
                {
                    const user = await server.storage.getAccountByID(socket.id);
                    if (!user) {
                        return;
                    }
                    const authed = await server.storage.getAccountByLogin(user.email, packet.password);
                    if (!authed) {
                        return;
                    }
                    const has_2fa =
                        typeof user.two_factor_secret === 'string' && user.two_factor_secret.length > 10;
                    if (has_2fa && (!packet.code || !verify_totp_code(user.two_factor_secret!, packet.code))) {
                        return;
                    }
                    await delete_user_account(server, socket.id, true);
                }
                return;
                return;
        }
    },
};
export default protocolv1;
