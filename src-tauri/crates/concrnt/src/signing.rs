use secp256k1::{ecdsa::RecoverableSignature, Message, SecretKey};
use sha3::{Digest as Sha3Digest, Keccak256};

use crate::Result;

pub fn sign(private_key_hex: &str, payload: &str) -> Result<String> {
    let private_key_bytes: [u8; 32] = hex::decode(private_key_hex)
        .map_err(|_| "private key is not valid hex".to_string())?
        .try_into()
        .map_err(|_| "invalid private key bytes".to_string())?;
    let secret_key =
        SecretKey::from_secret_bytes(private_key_bytes).map_err(|_| "invalid private key bytes".to_string())?;

    let message = Message::from_digest(Keccak256::digest(payload.as_bytes()).into());
    let signature = RecoverableSignature::sign_ecdsa_recoverable(message, &secret_key);
    let (recovery_id, compact) = signature.serialize_compact();

    let r = hex::encode(&compact[..32]);
    let s = hex::encode(&compact[32..64]);
    let v = match u8::from(recovery_id) {
        0 => "00",
        1 => "01",
        _ => return Err("invalid recovery id".into()),
    };

    Ok(format!("{r}{s}{v}"))
}
