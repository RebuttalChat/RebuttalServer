import event from '../../../events.ts';
import { type v1_packet_handler } from '../types.ts';

export const handle_leave_private_room: v1_packet_handler<'leave_private_room'> = async (server, socket, packet) => {
    const room = await server.storage.getRoomByID(packet.room_id);
    if (!room || room.owner === undefined) {
        server.sendTo(socket, {
            type: 'warning',
            reason: 'Private room not found',
        });
        return;
    }

    const members = room.members ?? [];
    if (!members.includes(packet.user_id)) {
        server.sendTo(socket, {
            type: 'warning',
            reason: 'User is not a member of this room',
        });
        return;
    }

    const is_self = packet.user_id === socket.id;
    const is_owner = room.owner === socket.id;
    const is_admin = await server.storage.getAccountPermission(socket.id, 'adminPrivateRoom');
    if (!is_self && !is_owner && !is_admin) {
        server.sendTo(socket, {
            type: 'warning',
            reason: 'Permission denied',
        });
        return;
    }

    for (const client of server.connections) {
        if (client.id === packet.user_id && client.current_room === room.id) {
            await server.setRoom(client, null);
        }
    }

    const remaining = members.filter((id) => id !== packet.user_id);
    if (remaining.length === 0) {
        await event.trigger('roomdelete', {
            roomUuid: room.id,
        });
        await server.storage.removeRoom(room.id);
    } else {
        room.members = remaining;
        if (room.owner === packet.user_id) {
            room.owner = remaining[0];
        }
        await server.storage.updateRoom(room);
    }

    await server.sendUpdateRooms();
    await server.sendPrivateRoomOverview();
};
