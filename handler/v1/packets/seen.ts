import { type v1_packet_handler } from '../types.ts';

export const handle_seen: v1_packet_handler<'seen'> = async (server, socket, packet) => {
    const { room_id, idx } = packet.ref;
    const room = await server.storage.getRoomByID(room_id);
    if (
        !room ||
        room.type !== 'text' ||
        (room.owner !== undefined && !(room.members ?? []).includes(socket.id))
    ) {
        server.sendTo(socket, {
            type: 'warning',
            reason: 'Invalid text room',
        });
        return;
    }

    const last_idx = await server.storage.getLastMessageIdx(room_id);
    if (last_idx === null || idx < 0 || idx > last_idx) {
        server.sendTo(socket, {
            type: 'warning',
            reason: 'Invalid message reference',
        });
        return;
    }

    const existing = await server.storage.getSeenMarkersForUser(socket.id);
    const current = existing.find((m) => m.room_id === room_id);
    if (current && idx <= current.idx) {
        return;
    }

    await server.storage.setSeenMarker(socket.id, room_id, idx);
    const account = await server.storage.getAccountByID(socket.id);
    const is_public_seen = account?.public_seen ?? true;
    const seen_packet = {
        type: 'update_seen' as const,
        user_id: socket.id,
        ref: { room_id, idx },
    };

    if (!is_public_seen) {
        server.sendToID(socket.id, seen_packet);
    } else {
        await server.sendToRoomMembers(room_id, seen_packet);
    }

};
