from pathlib import Path

import pytest
from cryptography import x509

from server.security.identity import CertificateIdentityResolver


CERT_DIR = Path("certificates")


@pytest.fixture
def resolver():
    return CertificateIdentityResolver.from_certificate_directory(CERT_DIR)


@pytest.mark.parametrize(
    "client_id",
    ["hospital_01", "hospital_02", "hospital_03"],
)
def test_trusted_hospital_certificate_resolves_correctly(resolver, client_id):
    certificate = x509.load_pem_x509_certificate(
        (CERT_DIR / f"{client_id}.crt").read_bytes()
    )

    assert resolver.resolve_der_certificate(
        certificate.public_bytes(__import__(
            "cryptography.hazmat.primitives.serialization",
            fromlist=["Encoding"],
        ).Encoding.DER)
    ) == client_id


def test_server_certificate_cannot_resolve_as_hospital(resolver):
    server_certificate = x509.load_pem_x509_certificate(
        (CERT_DIR / "server.crt").read_bytes()
    )

    from cryptography.hazmat.primitives.serialization import Encoding

    assert resolver.resolve_der_certificate(
        server_certificate.public_bytes(Encoding.DER)
    ) is None


def test_missing_or_invalid_certificate_is_rejected(resolver):
    assert resolver.resolve_der_certificate(None) is None
    assert resolver.resolve_der_certificate(b"") is None
    assert resolver.resolve_der_certificate(b"untrusted-certificate") is None


def test_duplicate_fingerprints_are_rejected():
    fingerprint = "a" * 64

    with pytest.raises(ValueError, match="Duplicate certificate fingerprint"):
        CertificateIdentityResolver({
            "hospital_01": fingerprint,
            "hospital_02": fingerprint,
        })


def test_invalid_fingerprint_length_is_rejected():
    with pytest.raises(ValueError, match="Invalid SHA-256 fingerprint"):
        CertificateIdentityResolver({
            "hospital_01": "abc123",
        })
