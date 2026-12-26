import { count_graphemes } from '../helpers.ts';
import { type v1_packet_handler } from '../types.ts';

export const handle_message_react: v1_packet_handler<'message_react'> = async (server, socket, packet) => {
    const { room_id, idx } = packet.ref;
    const message = await server.storage.getMessage(room_id, idx);
    if (!message) {
        server.sendTo(socket, {
            type: 'warning',
            reason: 'Message not found',
        });
        return;
    }

    const graphemes = count_graphemes(packet.reaction);
    if (graphemes > 1) {
        server.sendTo(socket, {
            type: 'warning',
            reason: 'Reaction must be a single grapheme cluster or empty',
        });
        return;
    }

    if (graphemes === 0) {
        delete message.reacts[socket.id];
    } else {
        message.reacts[socket.id] = packet.reaction;
    }

    const room = await server.storage.getRoomByID(room_id);
    if (!room || (room.owner !== undefined && !(room.members ?? []).includes(socket.id))) {
        server.sendTo(socket, {
            type: 'warning',
            reason: 'Permission denied',
        });
        return;
    }

    await server.storage.updateMessage(message);
    await server.sendToRoomMembers(room_id, {
        type: 'message_react',
        ref: message.ref,
        value: message.reacts,
    });

};
