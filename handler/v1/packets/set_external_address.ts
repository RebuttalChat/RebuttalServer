import { type v1_packet_handler } from '../types.ts';

export const handle_set_external_address: v1_packet_handler<'set_external_address'> = async (server, socket, packet) => {
    if (!(await server.storage.getAccountPermission(socket.id, 'serverConfig'))) {
        server.sendTo(socket, { type: 'warning', reason: 'Permission denied' });
        return;
    }
    server.config.externaldomain = packet.external_domain;
    server.config.externalport = packet.external_port;
    server.saveConfig();
    await server.sendServerConfig();
};
