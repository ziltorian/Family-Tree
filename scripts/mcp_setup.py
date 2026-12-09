"""Select a local archive and generate connection settings after a real handshake."""

import argparse
import asyncio
import json
import sys
from pathlib import Path
from uuid import UUID

from familytree.storage import Archives
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client


async def check_server(command, arguments, project_id, proposals):
    async with asyncio.timeout(20):
        async with stdio_client(StdioServerParameters(command=command, args=arguments)) as streams:
            async with ClientSession(*streams) as session:
                await session.initialize()
                names = {tool.name for tool in (await session.list_tools()).tools}
                result = await session.call_tool("project_info", {})
    if result.isError:
        detail = " ".join(item.text for item in result.content if item.type == "text")
        raise RuntimeError(f"Ошибка вызова project_info — {detail}")
    info = result.structuredContent
    if info is None and len(result.content) == 1 and result.content[0].type == "text":
        info = json.loads(result.content[0].text)
    if not isinstance(info, dict) or info.get("id") != project_id:
        raise RuntimeError("MCP не подтвердил UUID выбранного архива")
    if ("submit_proposal" in names) != proposals or info.get("proposals_enabled") != proposals:
        raise RuntimeError("MCP вернул неожиданный режим доступа")
    return info, len(names)


def select_project(data_dir, project_id):
    archives = Archives(data_dir)
    if project_id:
        archives.path(project_id)
        return str(project_id)
    projects = archives.list()["projects"]
    if not projects:
        raise RuntimeError(f"В папке {data_dir} нет доступных архивов")
    print(f"Папка архивов — {data_dir}")
    choices = {str(index): project for index, project in enumerate(projects, 1)}
    for number, project in choices.items():
        print(f"{number}. {project['name']} ({project['id']})")
    while True:
        choice = input("Номер архива (Enter — отмена): ").strip()
        if not choice:
            return None
        if choice in choices:
            return choices[choice]["id"]
        print("Выберите номер из списка.")


def main():
    parser = argparse.ArgumentParser(description="Подготовка подключения к FamilyTree MCP")
    parser.add_argument("--data-dir", type=Path, required=True)
    parser.add_argument("--project", type=UUID)
    parser.add_argument("--allow-proposals", action="store_true")
    options = parser.parse_args()

    data_dir = options.data_dir.resolve()
    project_id = select_project(data_dir, options.project)
    if project_id is None:
        return
    proposals = options.allow_proposals
    if options.project is None and not proposals:
        proposals = input("Разрешить агентам подавать предложения? [y/N]: ").strip().casefold() in {"y", "yes", "д", "да"}
    command = sys.executable
    arguments = ["-m", "familytree.mcp_server", "--data-dir", str(data_dir), "--project", project_id]
    if proposals:
        arguments.append("--allow-proposals")
    info, count = asyncio.run(check_server(command, arguments, project_id, proposals))
    print(f"MCP подключился к архиву «{info['name']}». Инструментов — {count}.")

    mode = "proposals" if proposals else "read-only"
    target = Path(__file__).resolve().parents[1] / "data" / "mcp" / project_id / mode
    target.mkdir(parents=True, exist_ok=True)
    # Forward slashes keep the paths valid in TOML and JSON on Windows.
    toml_args = [data_dir.as_posix() if value == str(data_dir) else value for value in arguments]
    (target / "codex.toml").write_text(
        f"[mcp_servers.familytree]\ncommand = {json.dumps(Path(command).as_posix(), ensure_ascii=False)}\n"
        f"args = {json.dumps(toml_args, ensure_ascii=False)}\n", encoding="utf-8"
    )
    for filename, settings in (("claude.json", {"type": "stdio"}), ("gemini.json", {"trust": False})):
        settings.update(command=command, args=arguments)
        (target / filename).write_text(
            json.dumps({"mcpServers": {"familytree": settings}}, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
    print(f"Готовые настройки — {target}")
    instructions = Path(__file__).resolve().parents[1] / "docs" / "research" / "README.md"
    print(f"Пошаговое подключение к клиенту — {instructions}")
    print("Добавляйте только запись familytree; не заменяйте файл с остальными настройками.")
    print("После подключения вызовите project_info и сверьте UUID архива.")


if __name__ == "__main__":
    try:
        main()
    except (EOFError, KeyboardInterrupt):
        sys.exit("Настройка отменена.")
    except (RuntimeError, OSError, TimeoutError) as exc:
        sys.exit(f"Ошибка настройки MCP — {exc}")
