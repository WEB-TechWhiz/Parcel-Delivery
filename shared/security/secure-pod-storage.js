const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');

class SecurePODStorage {
  constructor(options = {}) {
    this.baseDir = options.baseDir || process.env.POD_STORAGE_PATH || path.join(process.cwd(), 'storage', 'pod');
  }

  async upload({ fileBuffer, filename, metadata = {} }) {
    await fs.mkdir(this.baseDir, { recursive: true });
    const id = crypto.randomUUID();
    const safeName = `${id}-${path.basename(filename || 'pod.bin')}`;
    await fs.writeFile(path.join(this.baseDir, safeName), fileBuffer);
    return { key: safeName, url: `/secure/pod/${safeName}`, metadata };
  }

  async download(key) { return fs.readFile(path.join(this.baseDir, path.basename(key))); }
  async delete(key) { await fs.unlink(path.join(this.baseDir, path.basename(key))).catch((error) => { if (error.code !== 'ENOENT') throw error; }); }
}

module.exports = SecurePODStorage;
