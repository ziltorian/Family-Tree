"""Opt-in end-to-end SDK v1 handshake test, skipped without optional dependency."""
import asyncio
import json
import sys
from uuid import UUID,uuid4
from datetime import date
import pytest
pytest.importorskip("mcp")
from mcp import ClientSession,StdioServerParameters
from mcp.client.stdio import stdio_client
from familytree.storage import Archives

def test_mcp_stdio_tools(tmp_path):
    store=Archives(tmp_path)
    project=store.create("Synthetic MCP")
    pid=UUID(project["id"])
    async def scenario(allow):
        args=["-m","familytree.mcp_server","--data-dir",str(tmp_path),"--project",str(pid)]
        if allow:
            args.append("--allow-proposals")
        params=StdioServerParameters(command=sys.executable,args=args)
        async with stdio_client(params) as (reader,writer):
            async with ClientSession(reader,writer) as session:
                await session.initialize()
                names={tool.name for tool in (await session.list_tools()).tools}
                assert "project_info" in names and "get_proposal" in names
                assert ("submit_proposal" in names)==allow
                assert "get_research_record" not in names
                assert not any("approve" in n or "delete" in n for n in names)
                result=await session.call_tool("project_info",{})
                assert not result.isError
                if allow:
                    proposal={"id":str(uuid4()),"entity_id":str(uuid4()),"author":"synthetic",
                        "rationale":"Synthetic test","evidence":[{"repository":"Test","locator":"page 1","accessed":date.today().isoformat(),"level":"original","observation":"Synthetic observation"}],
                        "draft":{"op":"add_person","person":{"given_names":"Synthetic"}}}
                    result=await session.call_tool("submit_proposal",{"proposal":proposal})
                    assert not result.isError
                    result=await session.call_tool("get_proposal",{"proposal_id":proposal["id"]})
                    assert not result.isError
                    receipt=result.structuredContent
                    if receipt is None:
                        receipt=json.loads(result.content[0].text)
                    assert receipt=={"id":proposal["id"],"entity_id":proposal["entity_id"],
                                     "status":"pending","applied_revision":None}
                    serialized=json.dumps(receipt)
                    assert "Synthetic test" not in serialized
                    assert "Synthetic observation" not in serialized
                    assert "page 1" not in serialized
    asyncio.run(scenario(False))
    asyncio.run(scenario(True))
    assert store.graph(pid)["people"]==[]
    from familytree.research_inbox import Inbox
    assert Inbox(store,pid).list()["total"]==1

def test_parallel_mcp_clients_share_one_durable_inbox_item(tmp_path):
    store=Archives(tmp_path)
    pid=UUID(store.create("Synthetic MCP concurrency")["id"])

    async def submit(author):
        proposal={"id":str(uuid4()),"entity_id":str(uuid4()),"author":author,
            "rationale":"Synthetic concurrent submission",
            "evidence":[{"repository":"Synthetic register","locator":"page 2",
                "accessed":date.today().isoformat(),"level":"original",
                "observation":"Same synthetic observation"}],
            "draft":{"op":"add_person","person":{"given_names":"Concurrent candidate"}}}
        params=StdioServerParameters(command=sys.executable,args=["-m","familytree.mcp_server",
            "--data-dir",str(tmp_path),"--project",str(pid),"--allow-proposals"])
        async with stdio_client(params) as (reader,writer):
            async with ClientSession(reader,writer) as session:
                await session.initialize()
                result=await session.call_tool("submit_proposal",{"proposal":proposal})
                assert not result.isError
                receipt=result.structuredContent
                if receipt is None:
                    receipt=json.loads(result.content[0].text)
                return receipt

    async def scenario():
        return await asyncio.gather(submit("synthetic-client-a"),submit("synthetic-client-b"))
    receipts=asyncio.run(scenario())
    assert receipts[0]["id"]==receipts[1]["id"]
    assert receipts[0]["entity_id"]==receipts[1]["entity_id"]
    from familytree.research_inbox import Inbox
    assert Inbox(store,pid).list()["total"]==1
    assert store.graph(pid)["revision"]==0
    assert store.graph(pid)["people"]==[]

def test_scoped_local_tool_permissions(tmp_path):
    data=tmp_path/"data";root=tmp_path/"collection"
    root.mkdir();(root/"note.txt").write_text("Synthetic local note",encoding="utf-8")
    store=Archives(data);pid=UUID(store.create("Synthetic permissions")["id"])
    async def scenario(flags,inventory,text_read,media):
        args=["-m","familytree.mcp_server","--data-dir",str(data),"--project",str(pid)]+flags
        async with stdio_client(StdioServerParameters(command=sys.executable,args=args)) as (reader,writer):
            async with ClientSession(reader,writer) as session:
                await session.initialize()
                names={tool.name for tool in (await session.list_tools()).tools}
                assert ("scan_local_library" in names)==inventory
                assert ("read_local_text" in names)==text_read
                assert ("submit_local_media" in names)==media
                assert not any("approve" in name or "delete" in name for name in names)
    async def run():
        await scenario([],False,False,False)
        await scenario(["--local-root",str(root)],True,False,False)
        await scenario(["--local-root",str(root),"--allow-local-text"],True,True,False)
        await scenario(["--local-root",str(root),"--allow-proposals","--allow-local-media"],True,False,True)
    asyncio.run(run())
    assert store.graph(pid)["revision"]==0
