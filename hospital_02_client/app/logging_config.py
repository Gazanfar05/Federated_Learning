from __future__ import annotations

import logging
from pathlib import Path


def configure_logging(log_dir: Path, name: str = "hospital_02") -> logging.Logger:
    """Configure a named logger with console and UTF-8 file output.

    Args:
        log_dir: Log directory from ClientConfig.
        name: Logger name used to retrieve the configured logger.
    Returns:
        Logger writing INFO-and-higher messages to stream and hospital_02.log.
    Flow:
        Hospital2Client uses the returned logger for lifecycle and round messages.
    """
    log_dir.mkdir(parents=True, exist_ok=True)
    logger = logging.getLogger(name)
    logger.setLevel(logging.INFO)
    logger.handlers.clear()
    formatter = logging.Formatter("[%(levelname)s] %(message)s")

    stream = logging.StreamHandler()
    stream.setFormatter(formatter)
    logger.addHandler(stream)

    file_handler = logging.FileHandler(log_dir / "hospital_02.log", encoding="utf-8")
    file_handler.setFormatter(formatter)
    logger.addHandler(file_handler)
    logger.propagate = False
    return logger
