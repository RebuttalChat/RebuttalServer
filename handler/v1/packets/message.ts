import event from '../../../events.ts';
import { type v1_packet_handler } from '../types.ts';

export const handle_message: v1_packet_handler<'message'> = async (server, socket, packet) => {
    const room = await server.storage.getRoomByID(packet.room_id);
    if (
        !room ||
        room.type !== 'text' ||
        (room.owner !== undefined && !(room.members ?? []).includes(socket.id))
    ) {
        server.sendTo(socket, {
            type: 'warning',
            reason: 'Invalid text room',
            req_id: packet.req_id,
        });
        server.sendTo(socket, {
            type: 'message_receipt',
            req_id: packet.req_id,
            ref: undefined,
        });
        return;
    }

    const allow_create = await event.trigger('messagecreate', {
        roomUuid: packet.room_id,
        message: packet.message,
    });
    const allow_send = await event.trigger('messagesend', {
        userUuid: socket.id,
        userName: socket.name,
        roomUuid: packet.room_id,
        message: packet.message,
    });

    if (allow_create.cancelled || allow_send.cancelled) {
        server.sendTo(socket, {
            type: 'message_receipt',
            req_id: packet.req_id,
            ref: undefined,
        });
        return;
    }

    const full_message = await server.storage.addNewMessage(
        packet.room_id,
        socket.id,
        packet.message,
    );

    server.sendTo(socket, {
        type: 'message_receipt',
        req_id: packet.req_id,
        ref: full_message.ref,
    });

    await server.sendUpdatesMessages(packet.room_id);
    await server.sendToRoomMembers(packet.room_id, {
        type: 'send_message',
        message: full_message,
    });

};
