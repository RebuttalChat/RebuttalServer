import { type rebuttalSocket, type rebuttal } from '../../types.ts';
import { type v0_cts_packet } from '../../protocol/iface/v0/client_to_server.iface.ts';
import { checker } from '../../protocol/checker.ts';
import { handle_signup } from './packets/signup.ts';
import { handle_login } from './packets/login.ts';
import { handle_login_two_factor } from './packets/login_two_factor.ts';

export const protocolv0 = {
    handle: async function (
        server: rebuttal,
        socket: rebuttalSocket,
        data: unknown,
    ) {
        checker.v0_cts_packet.check(data);
        // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
        const packet = data as v0_cts_packet;

        switch (packet.type) {
            case 'signup':
                await handle_signup(server, socket, packet);
                return;
            case 'login':
                await handle_login(server, socket, packet);
                return;
            case 'login_two_factor':
                await handle_login_two_factor(server, socket, packet);
                return;
        }
    },
};

export default protocolv0;
