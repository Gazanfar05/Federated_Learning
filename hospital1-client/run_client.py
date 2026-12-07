from client.main import main

# Delegate argument handling to client.main; preserve its exit status when this
# file is invoked directly as the Python script entry point.
if __name__ == "__main__":
    raise SystemExit(main())
