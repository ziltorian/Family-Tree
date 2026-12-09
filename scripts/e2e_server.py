"""Production-like server for Playwright, isolated from real user data."""
import os
import socket
import tempfile
from pathlib import Path
import uvicorn
from familytree.api import create_app
from familytree.demo import create_demo
from familytree.storage import Archives
from familytree.research_inbox import Inbox
from familytree.research_journal import Journal,ResearchTask,SearchAttempt
from datetime import date
from uuid import UUID,uuid4

def main():
    root=Path(os.environ["FAMILYTREE_E2E_DIR"]).resolve(strict=True)
    temp=Path(tempfile.gettempdir()).resolve()
    if root.parent!=temp or not root.name.startswith("familytree-e2e-"):
        raise RuntimeError("E2E must use a new synthetic temporary directory")
    if any(root.iterdir()):
        raise RuntimeError("E2E directory must initially be empty")
    frontend=Path(__file__).resolve().parents[1]/"frontend"/"dist"
    if not (frontend/"index.html").is_file():
        raise RuntimeError("Run npm run build before E2E")
    store=Archives(root)
    demo=create_demo(store)
    journal=Journal(Inbox(store,UUID(demo["project_id"])))
    task=ResearchTask(id=uuid4(),title="Синтетический поиск",scope="Вымышленная книга за 1900 год")
    journal.create(task)
    journal.log(SearchAttempt(id=uuid4(),task_id=task.id,author="test",repository="Демо-архив",
        locator_or_query="Листы 1–5",searched_on=date.today(),result="not_found",note="Нет записи в просмотренных листах."))
    # Own the exact listening socket before advertising readiness. Never let
    # a test client mistake another local FamilyTree server for the fixture.
    with socket.socket() as sock:
        if os.name=="nt" and hasattr(socket,"SO_EXCLUSIVEADDRUSE"):
            sock.setsockopt(socket.SOL_SOCKET,socket.SO_EXCLUSIVEADDRUSE,1)
        else:
            sock.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1)
        sock.bind(("127.0.0.1",8765))
        sock.listen()
        server=uvicorn.Server(uvicorn.Config(create_app(root,frontend),host="127.0.0.1",port=8765,access_log=False))
        print("FAMILYTREE_SYNTHETIC_SOCKET_BOUND",flush=True)
        server.run(sockets=[sock])

if __name__=="__main__":
    main()
