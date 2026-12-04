# Key rotation (Indus Operations)

Procedure only. No key, secret or token value is ever written here, in a commit, a PR, a log or an activity row.

There are two independent secrets. **Never rotate both in the same deploy.** Ship each change with the next batch
deploy, unless it is a security response, in which case deploy at once.

## A. Token keys (`OPS_TOKEN_KEYS`, `OPS_TOKEN_KEY_ACTIVE`)

Sealed values (`v1.<key id>.<iv>.<ciphertext>`) carry their key id, so values sealed with an older key keep
opening while the newer key is active.

1. Generate 32 random bytes and base64-encode them on your own machine (for example `openssl rand -base64 32`).
2. In Vercel (project indus-operations, Production), edit `OPS_TOKEN_KEYS`: add the new key under the next id
   (`k1` → add `k2`). Keep every existing id.
3. Set `OPS_TOKEN_KEY_ACTIVE` to the new id. Ship with the next batch deploy.
4. Signed in as the Owner: Settings › Data and privacy › Keys and purge › **Re-encrypt with the active key**. The
   action refuses unless there are at least two keys and the active one is the newest id.
5. Wait for the receipt ("Re-encrypted N values with the active key; 0 remaining"). If anything remains, open the
   activity row's counts per column and run it again; a value sealed with a key no longer in the ring is reported,
   never guessed at.
6. At the next batch deploy, remove the old id from `OPS_TOKEN_KEYS`.

Rollback: before step 6, set `OPS_TOKEN_KEY_ACTIVE` back to the old id and deploy; both keys still open
everything. After step 6, restore the removed key from your password manager and redeploy.

Not re-keyed: the OAuth code verifier (`oauth_state.codeVerifierEnc`) lives minutes and expires before a rotation
completes.

## B. Client-document link secret (`OPS_DOC_TOKEN_SECRET`, `OPS_DOC_TOKEN_SECRET_PREVIOUS`)

Links verify with the current secret and, while it is set, the previous one.

1. Move the current value of `OPS_DOC_TOKEN_SECRET` into `OPS_DOC_TOKEN_SECRET_PREVIOUS`.
2. Set a new random `OPS_DOC_TOKEN_SECRET` (at least 32 characters). Deploy in a batch.
3. As the Owner, set Settings › Other rules › *Client link secret: last rotated* to today's date.
4. Settings › Data and privacy shows how many live links still need the previous secret and until when.
5. After that date (at most the link expiry, 60 days), remove `OPS_DOC_TOKEN_SECRET_PREVIOUS` at the next batch
   deploy.

Rollback: before step 5, swap the two values back and deploy; every link verifies again. After step 5, links
signed with the dropped secret stop working; send fresh links from the document.
