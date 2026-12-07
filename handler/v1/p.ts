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
import type { v1_shared_message_real } from '../../protocol/iface/v1/shared.iface.ts';
import {
    build_otpauth_uri,
    generate_totp_secret,
    verify_totp_code,
} from '../../totp.ts';
import { checker } from '../../protocol/checker.ts';

export const protocolv1 = {
    uploadDir: './uploads',
    uploadUri: './uploads',
    switch_protocol: async function (
        server: rebuttal,
        socket: rebuttalSocket,
        user: AccountStorage,
    ) {
        if (socket.id === null) {
            throw new Error('logged in user without an id');
        }
        if (socket.conn_uuid === null) {
            throw new Error('logged in user without a conn id');
        }
        // Connection has just transfered from another protocol to v1.
        // Give them the information they'd expect to have
        socket.suppress = server.isUserSuppressed(socket.id);
        server.sendTo(socket, {
            type: 'login',
            user_id: socket.id,
            success: true,
            conn_uuid: socket.conn_uuid,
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
        await server.sendUpdateRooms();
        await server.sendUpdateUsers();

        // TODO Chatdev later
    },
    handle: async function (
        server: rebuttal,
        socket: rebuttalSocket,
        data: unknown,
    ) {
        if (socket.id === null) {
            throw new Error('logged in user without an id');
        }
        if (socket.conn_uuid == null) {
            throw new Error("logged in user without a conn_uuid");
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
                            type: 'error',
                            message: 'Permission denied',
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
                            fs.mkdirSync(path.join(this.uploadDir, socket.id), {
                                recursive: true,
                            });
                            const reg = /[^a-z0-9-_]/gi;
                            let outputfilename = packet.file_name;
                            outputfilename = outputfilename.replace(reg, '');
                            const uuid = uuidv4();
                            const outputuri = path.join(
                                this.uploadUri,
                                socket.id,
                                outputfilename + uuid,
                            );
                            outputfilename = path.join(
                                this.uploadDir,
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
                    await server.sendUpdateRooms();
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
                    await server.sendUpdateRooms();
                }
                return;
            case 'video':
                {
                    if (!socket.current_room) {
                        return;
                    }
                    if (packet.to_user_id && packet.payload) {
                        server.sendToUserInRoom(packet.to_user_id, socket.current_room, {
                            type: 'video',
                            from_user_id: socket.id,
                            to_user_id: packet.to_user_id,
                            payload: packet.payload,
                        });
                    }
                }
                return;
            case 'go_live':
                {
                    if (!socket.current_room) {
                        return;
                    }
                    socket.live_state = packet.live_state;
                    server.sendToAllV1({
                        type: 'go_live',
                        live_state: packet.live_state,
                        live_label: packet.live_label,
                        user_id: socket.id,
                    });
                    if (packet.live_state) {
                        socket.live_label = packet.live_label;
                    } else {
                        socket.live_label = '';
                    }
                    await server.sendUpdateRooms();

                }
                return;
            case 'let_me_see':
                {
                    if (!socket.current_room) {
                        return;
                    }
                    const target = server.getVoiceSocket(packet.to_user_id, socket.current_room);
                    if (target) {
                        server.sendTo(target, {
                            type: 'let_me_see',
                            to_user_id: packet.to_user_id,
                            from_user_id: socket.id,
                            message: packet.message,
                        });
                    }
                }
                return;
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
                                type: 'error',
                                message: 'Not enough info',
                            });
                        }
                    } else {
                        server.sendTo(socket, {
                            type: 'error',
                            message: 'Permission denied "createRoom"',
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
                                type: 'error',
                                message: 'Not enough info',
                            });
                        }
                    } else {
                        server.sendTo(socket, {
                            type: 'error',
                            message: 'Permission denied "renameRoom"',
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
                                type: 'error',
                                message: 'Not enough info',
                            });
                        }
                    } else {
                        server.sendTo(socket, {
                            type: 'error',
                            message: 'Permission denied "renameUser"',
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
                                type: 'error',
                                message: 'Not enough info',
                            });
                        }
                    } else {
                        server.sendTo(socket, {
                            type: 'error',
                            message: 'Permission denied "removeRoom"',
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
                            if (packet.with_vengeance) {
                                // TODO Delete Messages
                                // TODO Delete Uploads
                            }
                            server.disconnectId(deleteuser);
                            await event.trigger('userdelete', {
                                userUuid: deleteuser,
                            });
                            server.disconnectId(deleteuser);
                            await server.storage.removeAccount(deleteuser);
                            await server.sendUpdateUsers();
                        } else {
                            server.sendTo(socket, {
                                type: 'error',
                                message: 'Not enough info',
                            });
                        }
                    } else {
                        console.log('Failed to delete');
                        server.sendTo(socket, {
                            type: 'error',
                            message: 'Permission denied "removeUser"',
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
                                type: 'error',
                                message: 'Not enough info',
                            });
                        }
                    } else {
                        server.sendTo(socket, {
                            type: 'error',
                            message: 'Permission denied "changeMessage"',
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
                                type: 'error',
                                message: 'Message not found',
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
                                type: 'error',
                                message: 'Permission denied "removeMessage"',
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
                            type: 'error',
                            message: 'Not enough info',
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
                                type: 'error',
                                message: 'Not enough info',
                            });
                        }
                    } else {
                        server.sendTo(socket, {
                            type: 'error',
                            message: 'Permission denied "setGroupPerm"',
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
                            type: 'error',
                            message: 'Permission denied "setGroupPerm"',
                        });
                        return;
                    }

                    if (!packet.group_name || !Array.isArray(packet.changes)) {
                        server.sendTo(socket, {
                            type: 'error',
                            message: 'Not enough info',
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
                                type: 'error',
                                message: 'Not enough info',
                            });
                        }
                    } else {
                        server.sendTo(socket, {
                            type: 'error',
                            message: 'Permission denied "setGroupPerm"',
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
                                type: 'error',
                                message: 'Not enough info',
                            });
                        }
                    } else {
                        server.sendTo(socket, {
                            type: 'error',
                            message: 'Permission denied "setUserGroup"',
                        });
                    }
                }
                return;
            case 'chat_dev':
                {
                    // Stripped for now, will come back to this later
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
                            type: 'error',
                            message: 'Permission denied',
                        });
                    }
                }
                return;
            case 'talking':
                {
                    const talker_id = socket.id;
                    if (talker_id && typeof packet.talking === 'boolean') {
                        server.setUserTalking(talker_id, packet.talking);
                    }

                    if (socket.current_room) {
                        server.sendToRoom(socket.current_room,
                            {
                                type: 'room_talking',
                                user_id: socket.id,
                                talking: packet.talking,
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
                    const trust = await server.storage.getDeviceTrust(packet.conn_uuid);
                    if (!trust || trust.user_id !== socket.id) {
                        server.sendTo(socket, { type: 'error', message: 'Device not found' });
                        return;
                    }
                    await server.storage.removeDeviceTrust(packet.conn_uuid);
                    server.disconnectConn(packet.conn_uuid);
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
                            type: 'error',
                            message: 'Two-factor authentication is already enabled',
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
                            type: 'error',
                            message: 'No pending two-factor setup',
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

                    if (socket.conn_uuid && socket.device) {
                        const now = Date.now();
                        const existing = await server.storage.getDeviceTrust(socket.conn_uuid);
                        await server.storage.updateDeviceTrust({
                            conn_uuid: socket.conn_uuid,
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
        }
    },
};
export default protocolv1;
