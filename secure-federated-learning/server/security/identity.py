from __future__ import annotations

import hashlib
from pathlib import Path
from typing import Mapping

from cryptography import x509
from cryptography.hazmat.primitives.serialization import Encoding


class CertificateIdentityResolver:
    """Map trusted certificate SHA-256 fingerprints to configured client IDs."""

    def __init__(self, trusted_fingerprints: Mapping[str, str]) -> None:
        """Normalize and validate a client-ID-to-fingerprint mapping.

        The mapping is loaded by the application setup; the normalized reverse
        index is then used by request dependencies to resolve peer certificates.
        """
        normalized: dict[str, str] = {}

        for client_id, fingerprint in trusted_fingerprints.items():
            normalized_fingerprint = fingerprint.replace(":", "").lower()

            if len(normalized_fingerprint) != 64:
                raise ValueError(f"Invalid SHA-256 fingerprint for {client_id}")

            if client_id in normalized.values():
                raise ValueError(f"Duplicate client identity: {client_id}")

            if normalized_fingerprint in normalized:
                raise ValueError("Duplicate certificate fingerprint detected")

            normalized[normalized_fingerprint] = client_id

        self._fingerprint_to_client = normalized

    @classmethod
    def from_certificate_directory(
        cls,
        certificate_dir: str | Path,
        client_ids: tuple[str, ...] = (
            "hospital_01",
            "hospital_02",
            "hospital_03",
        ),
    ) -> "CertificateIdentityResolver":
        """Build a resolver from PEM certificates in the configured directory.

        ``certificate_dir`` comes from application configuration and IDs default
        to the trusted hospitals; each DER certificate is fingerprinted before
        the resolver is used by TLS request identity dependencies.
        """
        directory = Path(certificate_dir)
        fingerprints: dict[str, str] = {}

        for client_id in client_ids:
            certificate_path = directory / f"{client_id}.crt"

            if not certificate_path.is_file():
                raise FileNotFoundError(
                    f"Trusted certificate not found: {certificate_path}"
                )

            certificate = x509.load_pem_x509_certificate(
                certificate_path.read_bytes()
            )
            fingerprints[client_id] = hashlib.sha256(
                certificate.public_bytes(encoding=Encoding.DER)
            ).hexdigest()

        return cls(fingerprints)

    def resolve_der_certificate(self, certificate_der: bytes | None) -> str | None:
        """Resolve TLS peer DER bytes to a trusted ID, or return ``None``.

        The Uvicorn protocol wrapper stores these bytes on request state; the
        request identity dependency returns the resolved hospital/admin ID.
        """
        if not certificate_der:
            return None

        fingerprint = hashlib.sha256(certificate_der).hexdigest()
        return self._fingerprint_to_client.get(fingerprint)

    def resolve_fingerprint(self, fingerprint: str) -> str | None:
        """Resolve a hexadecimal SHA-256 fingerprint with optional colons."""
        normalized = fingerprint.replace(":", "").lower()
        return self._fingerprint_to_client.get(normalized)
