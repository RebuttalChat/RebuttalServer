import { type v1_packet_handler } from '../types.ts';

export const handle_revoke_device: v1_packet_handler<'revoke_device'> = async (server, socket, packet) => {
    const trust = await server.storage.getDeviceTrust(packet.conn_id);
    if (!trust || trust.user_id !== socket.id) {
        server.sendTo(socket, { type: 'warning', reason: 'Device not found' });
        return;
    }
    await server.storage.removeDeviceTrust(packet.conn_id);
    server.disconnectConn(packet.conn_id);
    await server.sendUpdateDevices(socket.id);
};
