import event from '../../../events.ts';
import { type v1_packet_handler } from '../types.ts';

export const handle_remove_message: v1_packet_handler<'remove_message'> = async (server, socket, packet) => {
    const { room_id, idx } = packet.ref ?? {};

    if (!room_id || idx === undefined || idx === null) {
        server.sendTo(socket, {
            type: 'warning',
            reason: 'Not enough info',
        });
        return;
    }

    const previous_message = await server.storage.getMessage(room_id, idx);
    if (!previous_message) {
        server.sendTo(socket, {
            type: 'warning',
            reason: 'Message not found',
        });
        return;
    }

    const is_own = previous_message.user_id === socket.id;
    const can_remove_any = await server.storage.getAccountPermission(socket.id, 'removeMessage');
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

    const return_event = await event.trigger('messagechange', {
        roomUuid: room_id,
        newMessage: message,
        oldMessage: previous_message,
    });

    if (!return_event.cancelled) {
        await server.storage.removeMessage(room_id, idx);
        await server.sendUpdatesMessages(room_id);
    }
};
