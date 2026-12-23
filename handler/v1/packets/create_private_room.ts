import { v4 as uuidv4 } from 'uuid';
import event from '../../../events.ts';
import { type v1_packet_handler } from '../types.ts';

export const handle_create_private_room: v1_packet_handler<'create_private_room'> = async (server, socket, packet) => {
    if (!(await server.storage.getAccountPermission(socket.id, 'createPrivateRoom'))) {
        server.sendTo(socket, {
            type: 'warning',
            reason: 'Permission denied "createPrivateRoom"',
            req_id: packet.req_id,
        });
        server.sendTo(socket, {
            type: 'private_room_receipt',
            req_id: packet.req_id,
            room_id: undefined,
        });
        return;
    }

    const member_set = new Set<string>(packet.members);
    member_set.add(socket.id);
    const members = [...member_set];

    for (const member_id of members) {
        const account = await server.storage.getAccountByID(member_id);
        if (!account) {
            server.sendTo(socket, {
                type: 'warning',
                reason: 'Invalid member user ID',
                req_id: packet.req_id,
            });
            server.sendTo(socket, {
                type: 'private_room_receipt',
                req_id: packet.req_id,
                room_id: undefined,
            });
            return;
        }
    }

    if (!packet.room_name && members.length === 2) {
        const all_rooms = await server.storage.getAllRooms();
        const existing_dm = all_rooms.find((r) => {
            if (r.owner === undefined || r.type !== packet.room_type) {
                return false;
            }
            const r_members = r.members ?? [];
            return (
                r_members.length === 2 &&
                members.every((id) => r_members.includes(id))
            );
        });
        if (existing_dm) {
            server.sendTo(socket, {
                type: 'private_room_receipt',
                req_id: packet.req_id,
                room_id: existing_dm.id,
            });
            return;
        }
    }

    const room_uuid = uuidv4();
    await server.storage.createRoom({
        id: room_uuid,
        name: packet.room_name ?? '',
        type: packet.room_type,
        position: 0,
        owner: socket.id,
        members,
    });

    await event.trigger('roomcreate', {
        roomUuid: room_uuid,
    });

    server.sendTo(socket, {
        type: 'private_room_receipt',
        req_id: packet.req_id,
        room_id: room_uuid,
    });

    await server.sendUpdateRooms();
    await server.sendPrivateRoomOverview();
};
