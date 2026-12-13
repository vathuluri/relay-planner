// Wire-compatible with public/crypto.js. Provider must be native OpenSSL on device.
export const FORMAT = "relay-e2ee-v1";
export function createCryptoAdapter(provider, Buffer) {
  const context = (account, purpose) =>
    Buffer.from(JSON.stringify([FORMAT, account, purpose]), "utf8");
  const decode = (s, min, max) => {
    if (
      typeof s !== "string" ||
      s.length < min ||
      s.length > max ||
      s.length % 4 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(s)
    )
      throw Error("Invalid encrypted record.");
    return Buffer.from(s, "base64");
  };
  function decryptGCM(bytes, key, iv, aad) {
    if (bytes.length < 16) throw Error("Invalid encrypted record.");
    const decipher = provider.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAAD(aad);
    decipher.setAuthTag(bytes.subarray(-16));
    let partial, final;
    try {
      partial = decipher.update(bytes.subarray(0, -16));
      final = decipher.final();
      return Buffer.concat([partial, final]);
    } finally {
      partial?.fill(0);
      final?.fill(0);
    }
  }
  function encryptGCM(bytes, key, iv, aad) {
    const cipher = provider.createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(aad);
    return Buffer.concat([
      cipher.update(bytes),
      cipher.final(),
      cipher.getAuthTag(),
    ]);
  }
  function validateKeys(keys) {
    if (
      keys?.format !== FORMAT ||
      keys.publicKey?.kty !== "RSA" ||
      keys.publicKey.e !== "AQAB" ||
      typeof keys.publicKey.n !== "string" ||
      keys.publicKey.n.length !== 512
    )
      throw Error("Unsupported vault keys.");
    const id = provider
      .createHash("sha256")
      .update(keys.publicKey.n + ":" + keys.publicKey.e)
      .digest("base64");
    if (id !== keys.keyId) throw Error("Vault key mismatch.");
  }
  return {
    unlock(keys, password, accountId) {
      validateKeys(keys);
      const hex = password.trim().replaceAll("-", "");
      if (!/^[a-f0-9]{64}$/i.test(hex))
        throw Error("Enter your existing 64-character vault password.");
      const secret = Buffer.from(hex, "hex");
      let bytes;
      try {
        bytes = decryptGCM(
          decode(keys.wrappedPrivate?.ciphertext, 24, 8000),
          secret,
          decode(keys.wrappedPrivate?.iv, 16, 16),
          context(accountId, "recovery"),
        );
        const key = provider.createPrivateKey({
          key: bytes,
          format: "der",
          type: "pkcs8",
        });
        const pub = provider.createPublicKey(key).export({ format: "jwk" });
        if (pub.n !== keys.publicKey.n || pub.e !== keys.publicKey.e)
          throw Error("Vault key mismatch.");
        return key;
      } finally {
        secret.fill(0);
        bytes?.fill(0);
      }
    },
    open(envelope, key, accountId, purpose) {
      if (envelope?.format !== FORMAT)
        throw Error("Unsupported encrypted format.");
      const aad = context(accountId, purpose),
        iv = decode(envelope.iv, 16, 16),
        wrapped = decode(envelope.wrappedKey, 512, 512),
        body = decode(envelope.ciphertext, 24, 2000000);
      const raw = provider.privateDecrypt(
        {
          key,
          padding: provider.constants.RSA_PKCS1_OAEP_PADDING,
          oaepHash: "sha256",
          oaepLabel: aad,
        },
        wrapped,
      );
      let plain;
      try {
        if (raw.length !== 32) throw Error("Invalid content key.");
        plain = decryptGCM(body, raw, iv, aad);
        return JSON.parse(plain.toString("utf8"));
      } finally {
        raw.fill(0);
        plain?.fill(0);
      }
    },
    seal(value, keys, accountId, purpose) {
      validateKeys(keys);
      const raw = provider.randomBytes(32),
        iv = provider.randomBytes(12),
        aad = context(accountId, purpose),
        plain = Buffer.from(JSON.stringify(value), "utf8");
      try {
        if (plain.length > 1499980) throw Error("Schedule too large.");
        const publicKey = provider.createPublicKey({
          key: keys.publicKey,
          format: "jwk",
        });
        return {
          format: FORMAT,
          iv: iv.toString("base64"),
          wrappedKey: provider
            .publicEncrypt(
              {
                key: publicKey,
                padding: provider.constants.RSA_PKCS1_OAEP_PADDING,
                oaepHash: "sha256",
                oaepLabel: aad,
              },
              raw,
            )
            .toString("base64"),
          ciphertext: encryptGCM(plain, raw, iv, aad).toString("base64"),
        };
      } finally {
        raw.fill(0);
        plain.fill(0);
      }
    },
    id() {
      return provider.randomBytes(24).toString("hex");
    },
  };
}
