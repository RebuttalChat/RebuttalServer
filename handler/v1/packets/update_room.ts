import { type v1_packet_handler } from '../types.ts';

export const handle_update_room: v1_packet_handler<'update_room'> = async (server, socket, packet) => {
    if (await server.storage.getAccountPermission(socket.id, 'renameRoom')) {
        if (packet.room_name && packet.room_id) {
            const room = await server.storage.getRoomByID(packet.room_id);
            if (room) {
                room.name = packet.room_name;
                room.position = packet.position;
                await server.storage.updateRoom(room);
                await server.sendUpdateRooms();
                if (room.owner !== undefined) {
                    await server.sendPrivateRoomOverview();
                }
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
};
