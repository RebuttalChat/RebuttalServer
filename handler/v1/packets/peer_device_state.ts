import { type v1_packet_handler } from '../types.ts';

// eslint-disable-next-line @typescript-eslint/require-await
export const handle_peer_device_state: v1_packet_handler<'peer_device_state'> = async (server, socket, packet) => {
    if (!socket.current_room) {
        return;
    }
    if (packet.webcam !== undefined) {
        socket.peer_device_state.webcam = packet.webcam;
    }
    if (packet.audio !== undefined) {
        socket.peer_device_state.audio = packet.audio;
    }
    if (packet.livestream !== undefined) {
        socket.peer_device_state.livestream = packet.livestream;
    }
    if (packet.talking !== undefined) {
        socket.peer_device_state.talking = packet.talking;
    }
    server.syncPeerDeviceState(socket);
};
