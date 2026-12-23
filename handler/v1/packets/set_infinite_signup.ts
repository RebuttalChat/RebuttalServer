import { type v1_packet_handler } from '../types.ts';

export const handle_set_infinite_signup: v1_packet_handler<'set_infinite_signup'> = async (server, socket, packet) => {
    if (!(await server.storage.getAccountPermission(socket.id, 'serverConfig'))) {
        server.sendTo(socket, { type: 'warning', reason: 'Permission denied' });
        return;
    }
    server.config.infinitesignup = packet.group_name ?? undefined;
    server.saveConfig();
    await server.sendServerConfig();
};
