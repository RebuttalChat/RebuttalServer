import event from '../../../events.ts';
import { type v1_packet_handler } from '../types.ts';

export const handle_remove_room: v1_packet_handler<'remove_room'> = async (server, socket, packet) => {
    if (await server.storage.getAccountPermission(socket.id, 'removeRoom')) {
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
};
