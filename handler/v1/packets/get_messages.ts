import { type v1_packet_handler } from '../types.ts';

export const handle_get_messages: v1_packet_handler<'get_messages'> = async (server, socket, packet) => {
    const room = await server.storage.getRoomByID(packet.room_id);
    if (room && room.owner !== undefined && !(room.members ?? []).includes(socket.id)) {
        server.sendToID(socket.id, {
            type: 'update_text',
            room_id: packet.room_id,
            segment: packet.segment ?? 0,
            messages: [],
        });
        return;
    }

    const get_segment =
        packet.segment != undefined
            ? packet.segment
            : await server.storage.getTextRoomNewestSegment(packet.room_id);
    const return_segment = await server.storage.getTextForRoom(packet.room_id, get_segment);
    server.sendToID(socket.id, {
        type: 'update_text',
        room_id: packet.room_id,
        segment: get_segment,
        messages: return_segment,
    });
};
