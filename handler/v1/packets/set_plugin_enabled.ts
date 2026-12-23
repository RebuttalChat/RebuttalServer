import { type v1_packet_handler } from '../types.ts';

export const handle_set_plugin_enabled: v1_packet_handler<'set_plugin_enabled'> = async (server, socket, packet) => {
    if (!(await server.storage.getAccountPermission(socket.id, 'serverConfig'))) {
        server.sendTo(socket, { type: 'warning', reason: 'Permission denied' });
        return;
    }
    const next_plugins = new Set(server.pending_restart_config.plugins);
    if (packet.enabled) {
        next_plugins.add(packet.plugin_name);
    } else {
        next_plugins.delete(packet.plugin_name);
    }
    server.pending_restart_config.plugins = [...next_plugins];
    server.config.plugins = [...next_plugins];
    server.pending_restart_config.restart_required = true;
    server.saveConfig();
    await server.sendServerConfig();
};
