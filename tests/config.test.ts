import fs from 'fs';
import os from 'os';
import path from 'path';
import { load_config, get_default_config } from '../config.ts';
describe('config loading', () => {
    it('falls back to defaults when config file does not exist', () => {
        expect.assertions(1);
        const missing_path = path.join(os.tmpdir(), `nonexistent-rebuttal-${Date.now()}.json`);
        expect(load_config(missing_path)).toEqual(get_default_config());
    });

    it('merges partial config fields with defaults', () => {
        expect.assertions(4);
        const tmp_file = path.join(os.tmpdir(), `partial-rebuttal-${Date.now()}.json`);
        fs.writeFileSync(
            tmp_file,
            JSON.stringify({ servername: 'Custom Server', allow_config_updates: false }),
            'utf8',
        );
        try {
            const loaded = load_config(tmp_file);
            expect(loaded.servername).toBe('Custom Server');
            expect(loaded.allow_config_updates).toBe(false);
            expect(loaded.storage).toBe(get_default_config().storage);
            expect(loaded.port).toBe(9000);
        } finally {
            fs.unlinkSync(tmp_file);
        }
    });
});

it('disables allow_config_updates when config file is not writable', () => {
    expect.assertions(1);
    const tmp_file = path.join(os.tmpdir(), `readonly-rebuttal-${Date.now()}.json`);
    fs.writeFileSync(tmp_file, JSON.stringify({ allow_config_updates: true }), 'utf8');
    fs.chmodSync(tmp_file, 0o444);
    try {
        const loaded = load_config(tmp_file);
        expect(loaded.allow_config_updates).toBe(false);
    } finally {
        fs.chmodSync(tmp_file, 0o644);
        fs.unlinkSync(tmp_file);
    }
});
