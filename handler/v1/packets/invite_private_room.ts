import { type v1_shared_message_real } from '../../../protocol/iface/v1/shared.iface.ts';
import { type v1_packet_handler } from '../types.ts';

export const handle_invite_private_room: v1_packet_handler<'invite_private_room'> = async (server, socket, packet) => {
    const room = await server.storage.getRoomByID(packet.room_id);
    if (!room || room.owner === undefined) {
        server.sendTo(socket, {
            type: 'warning',
            reason: 'Private room not found',
        });
        return;
    }

    const existing_members = room.members ?? [];
    const is_member = existing_members.includes(socket.id);
    const is_admin = await server.storage.getAccountPermission(socket.id, 'adminPrivateRoom');
    if (!is_member && !is_admin) {
        server.sendTo(socket, {
            type: 'warning',
            reason: 'Permission denied',
        });
        return;
    }

    const added_names: string[] = [];
    const updated_member_set = new Set<string>(existing_members);
    for (const target_id of packet.user_ids) {
        if (updated_member_set.has(target_id)) {
            continue;
        }
        const target_account = await server.storage.getAccountByID(target_id);
        if (!target_account) {
            server.sendTo(socket, {
                type: 'warning',
                reason: 'Invalid user ID',
            });
            return;
        }
        updated_member_set.add(target_id);
        added_names.push(target_account.name);
    }

    if (added_names.length === 0) {
        return;
    }

    room.members = [...updated_member_set];
    await server.storage.updateRoom(room);

    await server.sendUpdateRooms();
    await server.sendPrivateRoomOverview();

    if (room.type === 'text') {
        const system_message: v1_shared_message_real = {
            ref: {
                room_id: room.id,
                idx: 0,
            },
            text: `${added_names.join(', ')} joined the room`,
            url: [],
            user_id: null,
            tags: [],
            attachment: [],
            reply: [],
            reacts: {},
            type: 'system',
            user_name: 'Server',
            img: '',
            created_at: Date.now(),
            edited_at: null,
        };

        await server.storage.addNewMessage(system_message);
        await server.sendUpdatesMessages(room.id);
        await server.sendToRoomMembers(room.id, {
            type: 'send_message',
            message: system_message,
        });
    }
};
