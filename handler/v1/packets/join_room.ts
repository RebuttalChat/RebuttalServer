import event from '../../../events.ts';
import { type v1_packet_handler } from '../types.ts';

export const handle_join_room: v1_packet_handler<'join_room'> = async (server, socket, packet) => {
    await event.trigger('userjoinroom', {
        userUuid: socket.id,
        userName: socket.name,
        roomUuid: packet.room_id,
    });
    await server.setRoom(socket, packet.room_id);
};
