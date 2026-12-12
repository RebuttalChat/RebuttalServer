import fs from 'fs';
import path from 'path';
import { env } from 'process';
import { type config } from './types.ts';

function can_write_config(config_path: string): boolean {
    try {
        const resolved = path.resolve(config_path);
        const target = fs.existsSync(resolved) ? resolved : path.dirname(resolved);
        fs.accessSync(target, fs.constants.W_OK);
        return true;
    } catch {
        return false;
    }
}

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

    if (merged.allow_config_updates && !merged.test_mode && !can_write_config(config_path)) {
        console.warn(
            `Config "${config_path}" is not writable; disabling config editing`,
        );
        merged.allow_config_updates = false;
    }

    return merged;
}