import requestws from 'superwstest';
import type { any_cts_packet, any_stc_packet } from '../protocol/iface/all.iface.ts';

export function connect_test_ws(server: Parameters<typeof requestws>[0]) {
    const chain = requestws(server).ws('/ipc', { rejectUnauthorized: false });
    const typed = {
        then: chain.then.bind(chain),
        sendJson(packet: any_cts_packet) {
            void chain.sendJson(packet);
            return typed;
        },
        expectJson(fn: (reply: any_stc_packet) => boolean) {
            // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
            void chain.expectJson((reply) => fn(reply as any_stc_packet));
            return typed;
        },
        exec(fn: () => void | Promise<void>) {
            void chain.exec(fn);
            return typed;
        },
        waitForJson(fn: (reply: any_stc_packet) => boolean, opts?: { timeout?: number }) {
            // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
            void chain.waitForJson((reply) => fn(reply as any_stc_packet), opts);
            return typed;
        },
        close() {
            void chain.close();
            return typed;
        },
        expectClosed() {
            return chain.expectClosed();
        },
        sendText(text: string) {
            void chain.sendText(text);
            return typed;
        },
    };
    return typed;
}
