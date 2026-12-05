import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api, clearSessionToken, setSessionToken } from "../api/client";
import {
  createUserKeyBundle,
  deleteCachedPrivateKey,
  isWebCryptoAvailable,
  loadCachedPrivateKey,
  rewrapPrivateKeyForPasswordChange,
  saveCachedPrivateKey,
  unwrapPrivateKeyFromBundle,
} from "../utils/e2ee";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [privateKey, setPrivateKey] = useState(null);
  const [loading, setLoading] = useState(true);

  const restoreSessionKey = useCallback(async (userObj) => {
    if (!userObj || !isWebCryptoAvailable()) {
      setPrivateKey(null);
      return;
    }
    const key = await loadCachedPrivateKey(userObj.id);
    setPrivateKey(key);
  }, []);

  const refreshMe = useCallback(async () => {
    try {
      const data = await api.session();
      if (data?.authenticated && data.user) {
        setUser(data.user);
        await restoreSessionKey(data.user);
      } else {
        clearSessionToken();
        setUser(null);
        setPrivateKey(null);
      }
    } catch {
      setUser(null);
      setPrivateKey(null);
    } finally {
      setLoading(false);
    }
  }, [restoreSessionKey]);

  useEffect(() => {
    refreshMe();
  }, [refreshMe]);

  const ensureAndUnlockKeys = async (userObj, password) => {
    if (!isWebCryptoAvailable() || !userObj) return userObj;

    if (userObj.has_e2ee_keys && userObj.encrypted_private_key && userObj.key_salt) {
      try {
        const key = await unwrapPrivateKeyFromBundle(
          userObj.encrypted_private_key,
          userObj.key_salt,
          password
        );
        setPrivateKey(key);
        await saveCachedPrivateKey(userObj.id, key);
        return userObj;
      } catch {
        setPrivateKey(null);
        return userObj;
      }
    }

    // Legacy account without E2EE keys yet: initialize ECDH P-256 bundle now
    const bundle = await createUserKeyBundle(password);
    const updated = await api.saveE2eeKeys({
      public_key: bundle.publicKeyJwkString,
      encrypted_private_key: bundle.encryptedPrivateKeyJson,
      key_salt: bundle.keySaltB64,
    });
    setUser(updated.user);
    setPrivateKey(bundle.privateKey);
    await saveCachedPrivateKey(updated.user.id, bundle.privateKey);
    return updated.user;
  };

  const login = async (email, password) => {
    const data = await api.login({ email, password });
    if (data.session_token) setSessionToken(data.session_token);
    setUser(data.user);
    return ensureAndUnlockKeys(data.user, password);
  };

  const register = async (full_name, email, password) => {
    let keyPayload = {};
    let generatedPrivateKey = null;
    if (isWebCryptoAvailable()) {
      const bundle = await createUserKeyBundle(password);
      generatedPrivateKey = bundle.privateKey;
      keyPayload = {
        public_key: bundle.publicKeyJwkString,
        encrypted_private_key: bundle.encryptedPrivateKeyJson,
        key_salt: bundle.keySaltB64,
      };
    }

    const data = await api.register({ full_name, email, password, ...keyPayload });
    if (data.session_token) setSessionToken(data.session_token);
    setUser(data.user);
    if (generatedPrivateKey) {
      setPrivateKey(generatedPrivateKey);
      await saveCachedPrivateKey(data.user.id, generatedPrivateKey);
    }
    return data.user;
  };

  const unlockWithPassword = async (password) => {
    if (!user) throw new Error("Sign in first to unlock your vault key.");
    if (!isWebCryptoAvailable()) {
      throw new Error("WebCrypto API requires HTTPS or localhost.");
    }

    if (user.has_e2ee_keys && user.encrypted_private_key && user.key_salt) {
      try {
        const key = await unwrapPrivateKeyFromBundle(
          user.encrypted_private_key,
          user.key_salt,
          password
        );
        setPrivateKey(key);
        await saveCachedPrivateKey(user.id, key);
        return key;
      } catch {
        throw new Error("Incorrect password — unable to unwrap your vault encryption key.");
      }
    }

    const bundle = await createUserKeyBundle(password);
    const updated = await api.saveE2eeKeys({
      public_key: bundle.publicKeyJwkString,
      encrypted_private_key: bundle.encryptedPrivateKeyJson,
      key_salt: bundle.keySaltB64,
    });
    setUser(updated.user);
    setPrivateKey(bundle.privateKey);
    await saveCachedPrivateKey(updated.user.id, bundle.privateKey);
    return bundle.privateKey;
  };

  const changePassword = async (currentPassword, newPassword) => {
    if (!user) throw new Error("Authentication required.");
    let rewrapped = null;
    if (isWebCryptoAvailable() && user.has_e2ee_keys && user.encrypted_private_key && user.key_salt) {
      rewrapped = await rewrapPrivateKeyForPasswordChange(
        user.encrypted_private_key,
        user.key_salt,
        currentPassword,
        newPassword
      );
    } else if (isWebCryptoAvailable()) {
      const fresh = await createUserKeyBundle(newPassword);
      rewrapped = {
        publicKeyJwkString: fresh.publicKeyJwkString,
        encryptedPrivateKeyJson: fresh.encryptedPrivateKeyJson,
        keySaltB64: fresh.keySaltB64,
        privateKey: fresh.privateKey,
      };
    }

    const res = await api.changePassword({
      current_password: currentPassword,
      new_password: newPassword,
      ...(rewrapped
        ? {
            public_key: rewrapped.publicKeyJwkString,
            encrypted_private_key: rewrapped.encryptedPrivateKeyJson,
            key_salt: rewrapped.keySaltB64,
          }
        : {}),
    });
    setUser(res.user);
    if (rewrapped?.privateKey) {
      setPrivateKey(rewrapped.privateKey);
      await saveCachedPrivateKey(res.user.id, rewrapped.privateKey);
    }
    return res;
  };

  const logout = async () => {
    const currentId = user?.id;
    try {
      await api.logout();
    } finally {
      clearSessionToken();
      await deleteCachedPrivateKey(currentId);
      setPrivateKey(null);
      setUser(null);
    }
  };

  const e2eeNeedsUnlock = Boolean(user && isWebCryptoAvailable() && !privateKey);

  return (
    <AuthContext.Provider
      value={{
        user,
        privateKey,
        e2eeNeedsUnlock,
        unlockWithPassword,
        changePassword,
        loading,
        login,
        register,
        logout,
        refreshMe,
        setUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
