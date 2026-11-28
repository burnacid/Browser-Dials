// Browser side of passkeys: converts the server's JSON options into what
// navigator.credentials expects, and the resulting credential back to JSON.
'use strict';

const PortalWebAuthn = (() => {
  function isSupported() {
    return window.isSecureContext
      && typeof window.PublicKeyCredential === 'function'
      && !!navigator.credentials;
  }

  function fromBase64url(text) {
    const base64 = String(text).replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes.buffer;
  }

  function toBase64url(buffer) {
    if (!buffer) return undefined;
    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function decodeDescriptors(list) {
    return (list || []).map(item => ({ ...item, id: fromBase64url(item.id) }));
  }

  /** Runs a registration ceremony and returns RegistrationResponseJSON for the server. */
  async function register(optionsJson) {
    const publicKey = {
      ...optionsJson,
      challenge: fromBase64url(optionsJson.challenge),
      user: { ...optionsJson.user, id: fromBase64url(optionsJson.user.id) },
      excludeCredentials: decodeDescriptors(optionsJson.excludeCredentials),
    };
    const credential = await navigator.credentials.create({ publicKey });
    const response = credential.response;
    return {
      id: credential.id,
      rawId: toBase64url(credential.rawId),
      type: credential.type,
      authenticatorAttachment: credential.authenticatorAttachment || undefined,
      clientExtensionResults: credential.getClientExtensionResults(),
      response: {
        clientDataJSON: toBase64url(response.clientDataJSON),
        attestationObject: toBase64url(response.attestationObject),
        transports: typeof response.getTransports === 'function' ? response.getTransports() : [],
      },
    };
  }

  /** Runs an authentication ceremony and returns AuthenticationResponseJSON for the server. */
  async function authenticate(optionsJson) {
    const publicKey = {
      ...optionsJson,
      challenge: fromBase64url(optionsJson.challenge),
      allowCredentials: decodeDescriptors(optionsJson.allowCredentials),
    };
    const credential = await navigator.credentials.get({ publicKey });
    const response = credential.response;
    return {
      id: credential.id,
      rawId: toBase64url(credential.rawId),
      type: credential.type,
      authenticatorAttachment: credential.authenticatorAttachment || undefined,
      clientExtensionResults: credential.getClientExtensionResults(),
      response: {
        clientDataJSON: toBase64url(response.clientDataJSON),
        authenticatorData: toBase64url(response.authenticatorData),
        signature: toBase64url(response.signature),
        userHandle: toBase64url(response.userHandle),
      },
    };
  }

  /** Turns a WebAuthn DOMException into a message worth showing. */
  function describeError(err) {
    if (err && err.name === 'NotAllowedError') return 'Passkey request was cancelled or timed out.';
    if (err && err.name === 'InvalidStateError') return 'This passkey is already registered.';
    if (err && err.name === 'SecurityError') return 'Passkeys need this portal to be opened over HTTPS at its configured address.';
    return (err && err.message) || 'Passkey request failed.';
  }

  return { isSupported, register, authenticate, describeError };
})();
