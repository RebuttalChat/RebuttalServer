import { v4 as uuidv4 } from 'uuid';
import event from '../../../events.ts';
import { type v1_packet_handler } from '../types.ts';

export const handle_create_room: v1_packet_handler<'create_room'> = async (server, socket, packet) => {
    if (await server.storage.getAccountPermission(socket.id, 'createRoom')) {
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
};
