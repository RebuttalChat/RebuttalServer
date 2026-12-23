import event from '../../../events.ts';
import { type v1_packet_handler } from '../types.ts';

export const handle_leave_room: v1_packet_handler<'leave_room'> = async (server, socket, _packet) => {
    if (!socket.current_room) {
        return;
    }
    await event.trigger('userleaveroom', {
        userUuid: socket.id,
        userName: socket.name,
        roomUuid: socket.current_room,
    });
    await server.setRoom(socket, null);
};
