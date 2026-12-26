import { type v1_packet_handler } from '../types.ts';

export const handle_set_server_motd: v1_packet_handler<'set_server_motd'> = async (server, socket, packet) => {
    if (!(await server.storage.getAccountPermission(socket.id, 'serverConfig'))) {
        server.sendTo(socket, { type: 'warning', reason: 'Permission denied' });
        return;
    }
    server.config.servermotd = packet.message;
    server.saveConfig();
    server.sendUpdateServer();
};
