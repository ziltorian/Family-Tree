import argparse
import socket
import threading
import webbrowser
from pathlib import Path
import uvicorn
from .api import create_app

def main():
    parser = argparse.ArgumentParser(description="FamilyTree local archive")
    parser.add_argument("--data-dir", type=Path)
    parser.add_argument("--frontend", type=Path, default=Path(__file__).resolve().parents[3]/"frontend"/"dist")
    parser.add_argument("--port", type=int, default=0)
    parser.add_argument("--no-browser", action="store_true")
    parser.add_argument("--enable-face-detection",action="store_true")
    args = parser.parse_args()
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", args.port))
        sock.listen()
        port = sock.getsockname()[1]
        app = create_app(args.data_dir, args.frontend,enable_face_detection=args.enable_face_detection)
        server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, access_log=False))
        print(f"FamilyTree: http://127.0.0.1:{port}", flush=True)
        if not args.no_browser:
            def launch():
                import time
                for _ in range(100):
                    if server.started:
                        webbrowser.open(f"http://127.0.0.1:{port}")
                        return
                    time.sleep(0.1)
            threading.Thread(target=launch, daemon=True).start()
        server.run(sockets=[sock])

if __name__ == "__main__":
    main()
