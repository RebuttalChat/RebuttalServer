import fs from 'fs';
import { env } from 'process';
import { type config } from './types.ts';

export function get_default_config(): config {
    return {
        port: 9000,
        storage: env['REBUTTAL_STORAGE'] ?? 'sqlite',
        plugins: env['REBUTTAL_PLUGINS'] ? env['REBUTTAL_PLUGINS'].split(' ') : ['webclient'],
        certpath: 'cert.pem',
        keypath: 'key.pem',
        servername: env['REBUTTAL_NAME'] ?? 'Rebuttal',
        serverimg: 'img/logo.svg',
        gravatarfallback: env['REBUTTAL_AVATARS'] ?? 'monsterid',
        infinitesignup: env['REBUTTAL_INFINITE_SIGNUP'],
        allow_config_updates: true,
        test_mode: false,
    };
}

export function load_config(config_path: string): config {
    const raw = fs.existsSync(config_path)
        ? fs.readFileSync(config_path, 'utf8')
        : '{}';

    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
    const parsed = JSON.parse(raw) as Partial<config>;
    const merged: config = get_default_config();

    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
    for (const [key, value] of Object.entries(parsed) as [keyof config, config[keyof config]][]) {
        if (value !== undefined) {
            // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
            (merged as unknown as Record<string, unknown>)[key] = value;
        }
    }

    return merged;
}