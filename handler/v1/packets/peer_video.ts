import { type v1_packet_handler } from '../types.ts';

// eslint-disable-next-line @typescript-eslint/require-await
export const handle_peer_video: v1_packet_handler<'peer_video'> = async (server, socket, packet) => {
    if (!socket.current_room) {
        return;
    }
    const target = server.getPeerSocket(packet.to);
    if (
        target &&
        target.current_room === socket.current_room &&
        packet.payload !== undefined
    ) {
        server.sendTo(target, {
            type: 'peer_video',
            from: socket.peer_id,
            to: packet.to,
            payload: packet.payload,
        });
    }
};
