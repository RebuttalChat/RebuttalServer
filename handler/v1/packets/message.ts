import event from '../../../events.ts';
import { type v1_shared_message_real } from '../../../protocol/iface/v1/shared.iface.ts';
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

    const full_message: v1_shared_message_real = {
        ref: {
            room_id: packet.room_id,
            idx: 0,
        },
        user_id: socket.id,
        user_name: '',
        text: packet.message.text,
        tags: packet.message.tags,
        url: packet.message.url,
        attachment: packet.message.attachment,
        reply: packet.message.reply,
        reacts: {},
        type: '',
        img: '',
        created_at: Date.now(),
        edited_at: null,
    };


    await server.storage.addNewMessage(full_message);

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
