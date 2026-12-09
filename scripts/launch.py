"""Install missing project dependencies, build the UI and launch FamilyTree."""
import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import sysconfig
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
BACKEND = ROOT / "backend"
FRONTEND = ROOT / "frontend"
STATE_FILE = ROOT / ".familytree-launch-state.json"


class LaunchError(RuntimeError):
    """An actionable setup or launch error."""


def run(command, cwd=ROOT, *, env=None):
    print("\n>", subprocess.list2cmdline([str(part) for part in command]), flush=True)
    subprocess.run([str(part) for part in command], cwd=cwd, check=True, env=env)


def digest_files(paths):
    digest = hashlib.sha256()
    for path in sorted(paths, key=lambda item: item.as_posix()):
        digest.update(path.relative_to(ROOT).as_posix().encode("utf-8"))
        digest.update(b"\0")
        digest.update(path.read_bytes())
        digest.update(b"\0")
    return digest.hexdigest()


def frontend_files():
    return [
        path
        for path in FRONTEND.rglob("*")
        if path.is_file() and not {"node_modules", "dist", ".git"}.intersection(path.parts)
    ]


def read_state():
    try:
        return json.loads(STATE_FILE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def write_state(state):
    temporary = STATE_FILE.with_suffix(".tmp")
    temporary.write_text(json.dumps(state, indent=2), encoding="utf-8")
    temporary.replace(STATE_FILE)


def find_uv():
    uv = shutil.which("uv")
    if uv:
        return uv

    scheme = "nt_user" if os.name == "nt" else "posix_user"
    executable = "uv.exe" if os.name == "nt" else "uv"
    user_uv = Path(sysconfig.get_path("scripts", scheme)) / executable
    if user_uv.is_file():
        return str(user_uv)

    print("Шаг 1: устанавливаю инструмент для Python-зависимостей (uv).", flush=True)
    try:
        run([sys.executable, "-m", "pip", "install", "--user", "uv"])
    except subprocess.CalledProcessError as exc:
        raise LaunchError(
            "Не удалось установить uv через pip. Проверьте подключение к интернету "
            "и наличие pip в выбранном Python."
        ) from exc
    if user_uv.is_file():
        return str(user_uv)
    uv = shutil.which("uv")
    if uv:
        return uv
    raise LaunchError("uv установился, но его команда не найдена. Перезапустите launch.cmd.")


def node_search_path():
    candidates = []
    program_files = os.environ.get("ProgramFiles")
    local_app_data = os.environ.get("LOCALAPPDATA")
    if program_files:
        candidates.append(Path(program_files) / "nodejs")
    if local_app_data:
        candidates.append(Path(local_app_data) / "Programs" / "nodejs")
    for directory in candidates:
        if (directory / ("npm.cmd" if os.name == "nt" else "npm")).is_file():
            os.environ["PATH"] = str(directory) + os.pathsep + os.environ.get("PATH", "")
            break


def find_npm():
    node_search_path()
    npm = shutil.which("npm")
    if npm:
        return npm

    if os.name == "nt":
        winget = shutil.which("winget")
        if not winget:
            raise LaunchError(
                "Не найден Node.js/npm, а winget недоступен для автоматической установки. "
                "Установите Node.js LTS с https://nodejs.org/ и снова запустите launch.cmd."
            )
        print("Шаг 2: устанавливаю Node.js LTS, нужный для первого запуска.", flush=True)
        try:
            run(
                [
                    winget,
                    "install",
                    "--id",
                    "OpenJS.NodeJS.LTS",
                    "--exact",
                    "--accept-source-agreements",
                    "--accept-package-agreements",
                ]
            )
        except subprocess.CalledProcessError as exc:
            raise LaunchError(
                "Не удалось установить Node.js через winget. Установите Node.js LTS "
                "с https://nodejs.org/ и снова запустите launch.cmd."
            ) from exc
        node_search_path()
        npm = shutil.which("npm")
        if npm:
            return npm
        raise LaunchError(
            "Node.js установился, но Windows ещё не видит npm. Закройте это окно "
            "и запустите launch.cmd снова."
        )

    raise LaunchError(
        "Не найден Node.js/npm. Установите Node.js LTS с https://nodejs.org/ "
        "и снова запустите scripts/launch.py."
    )


def main():
    parser = argparse.ArgumentParser(description="Первый запуск FamilyTree")
    parser.add_argument("--data-dir", type=Path, default=ROOT / "data" / "projects")
    parser.add_argument("--demo", action="store_true", help="Создать НОВЫЙ вымышленный архив")
    parser.add_argument("--skip-install", action="store_true", help="Не устанавливать зависимости")
    parser.add_argument("--skip-build", action="store_true", help="Не пересобирать интерфейс")
    parser.add_argument("--setup-only", action="store_true", help="Только установить и собрать")
    parser.add_argument("--no-browser", action="store_true")
    parser.add_argument("--port", type=int, default=0)
    parser.add_argument("--mcp", action="store_true", help="Добавить SDK для MCP")
    parser.add_argument("--mcp-setup", action="store_true", help="Подготовить подключение к MCP")
    parser.add_argument("--project", help="UUID архива для --mcp-setup")
    parser.add_argument("--allow-proposals", action="store_true", help="Разрешить предложения через MCP")
    args = parser.parse_args()
    if (args.project or args.allow_proposals) and not args.mcp_setup:
        parser.error("--project и --allow-proposals используются с --mcp-setup")

    if sys.version_info < (3, 12):
        raise LaunchError(
            f"Нужен Python 3.12 или новее, сейчас запущен {sys.version.split()[0]}. "
            "На Windows запустите launch.cmd, чтобы установить Python автоматически."
        )

    data = args.data_dir.expanduser().resolve()
    if args.mcp_setup:
        if not data.is_dir():
            raise LaunchError(f"Папка архивов не найдена — {data}")
        environment = ROOT / "data" / ".venv-mcp"
        python = environment / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
        if not args.skip_install:
            run([find_uv(), "sync", "--project", BACKEND, "--locked", "--no-dev", "--group", "mcp",
                 "--python", sys.executable], env=os.environ | {"UV_PROJECT_ENVIRONMENT": str(environment)})
        if not python.is_file():
            raise LaunchError("Окружение MCP не найдено. Запустите без --skip-install.")
        command = [python, ROOT / "scripts" / "mcp_setup.py", "--data-dir", data]
        if args.project:
            command += ["--project", args.project]
        if args.allow_proposals:
            command += ["--allow-proposals"]
        run(command)
        return

    print("FamilyTree — подготовка и запуск", flush=True)
    if args.skip_install:
        uv = shutil.which("uv")
        if not uv:
            scheme = "nt_user" if os.name == "nt" else "posix_user"
            user_uv = Path(sysconfig.get_path("scripts", scheme)) / ("uv.exe" if os.name == "nt" else "uv")
            if not user_uv.is_file():
                raise LaunchError("uv не найден. Сначала выполните обычную установку.")
            uv = str(user_uv)
    else:
        uv = find_uv()
    npm = None if args.skip_install and args.skip_build else find_npm()
    groups = ["--group", "mcp"] if args.mcp else []
    python_command = [uv, "run", "--no-sync", "--project", str(BACKEND), *groups, "python"]
    state = read_state()

    if not args.skip_install:
        print("\nШаг 3: проверяю и устанавливаю Python-зависимости FamilyTree.", flush=True)
        run([uv, "sync", "--locked", "--project", str(BACKEND), "--python", sys.executable, *groups])

        package_hash = digest_files([FRONTEND / "package.json", FRONTEND / "package-lock.json"])
        vite = FRONTEND / "node_modules" / ".bin" / ("vite.cmd" if os.name == "nt" else "vite")
        if state.get("frontend_dependencies") == package_hash and vite.is_file():
            print("Зависимости интерфейса уже установлены.", flush=True)
        else:
            print("\nШаг 4: устанавливаю зависимости интерфейса.", flush=True)
            install_command = "ci" if (FRONTEND / "package-lock.json").is_file() else "install"
            run([npm, install_command], FRONTEND)
        state["frontend_dependencies"] = package_hash

    if not args.skip_build:
        build_hash = digest_files(frontend_files())
        built_index = FRONTEND / "dist" / "index.html"
        if state.get("frontend_build") == build_hash and built_index.is_file():
            print("Интерфейс уже собран; использую готовую сборку.", flush=True)
        else:
            print("\nСобираю интерфейс приложения.", flush=True)
            run([npm, "run", "build"], FRONTEND)
        state["frontend_build"] = build_hash

    if not (FRONTEND / "dist" / "index.html").is_file():
        raise LaunchError("Сборка интерфейса не найдена. Запустите launch.cmd без --skip-build.")

    if not args.skip_install:
        write_state(state)

    print("\nПапка архивов:", data, flush=True)
    if args.demo:
        run([*python_command, "-m", "familytree.demo", "--data-dir", str(data)])
    if args.setup_only:
        print("\nГотово. Следующий запуск: дважды щёлкните launch.cmd.", flush=True)
        return

    print("\nЗапускаю FamilyTree. Оставьте это окно открытым.", flush=True)
    run(
        [
            *python_command,
            "-m",
            "familytree",
            "--data-dir",
            str(data),
            "--frontend",
            str(FRONTEND / "dist"),
            "--port",
            str(args.port),
            *(["--no-browser"] if args.no_browser else []),
        ]
    )


if __name__ == "__main__":
    # Windows redirected consoles may use a legacy code page. Keep diagnostic
    # output from aborting installation; child Python uses UTF-8 as well.
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="backslashreplace")
    os.environ.setdefault("PYTHONIOENCODING", "utf-8")
    try:
        main()
    except subprocess.CalledProcessError as exc:
        print(
            f"\nОшибка: команда завершилась с кодом {exc.returncode}. "
            "Исправьте показанную выше причину и снова запустите launch.cmd.",
            file=sys.stderr,
        )
        sys.exit(exc.returncode or 1)
    except LaunchError as exc:
        print(f"\nОшибка: {exc}", file=sys.stderr)
        sys.exit(1)
    except KeyboardInterrupt:
        print("\nFamilyTree остановлен.", flush=True)
        sys.exit(130)
