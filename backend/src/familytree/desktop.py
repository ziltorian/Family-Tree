"""Native launcher for the local browser editor and durable folder jobs.

Tk runs only on the main thread. Network server and import workers never access
widgets directly. No filesystem picker endpoint is exposed over HTTP.
"""
import argparse
import queue
import socket
import sys
import threading
import time
import webbrowser
from pathlib import Path
from uuid import UUID
import tkinter as tk
from tkinter import filedialog, messagebox, ttk
import uvicorn
from platformdirs import user_data_path
from .api import create_app
from .storage import Archives, StoreError
from .indexer import IndexQueue
from .snapshots import publish_snapshot,restore_snapshot

def default_frontend():
    if getattr(sys,"frozen",False):
        return Path(sys._MEIPASS)/"frontend"
    return Path(__file__).resolve().parents[3]/"frontend"/"dist"

class Desktop:
    def __init__(self,root,data_dir: Path,frontend: Path,enable_face_detection=False):
        self.root=root
        self.store=Archives(data_dir)
        self.jobs=IndexQueue(self.store)
        self.events=queue.Queue()
        self.worker=None
        self.job_id=None
        self.closing=False
        self.projects=[]
        self.current_jobs=[]
        self.sock=socket.socket()
        self.sock.bind(("127.0.0.1",0))
        self.sock.listen()
        self.url=f"http://127.0.0.1:{self.sock.getsockname()[1]}"
        self.server=uvicorn.Server(uvicorn.Config(create_app(data_dir,frontend,enable_face_detection=enable_face_detection),host="127.0.0.1",
                                                 port=self.sock.getsockname()[1],access_log=False))
        self.server_thread=threading.Thread(target=self.serve,daemon=True)
        root.title("FamilyTree — локальный архив")
        root.geometry("680x510")
        root.minsize(480,380)
        root.protocol("WM_DELETE_WINDOW",self.close)
        frame=ttk.Frame(root,padding=18);frame.pack(fill="both",expand=True)
        ttk.Label(frame,text="FamilyTree",font=("TkDefaultFont",20,"bold")).pack(anchor="w")
        ttk.Label(frame,text="Локальный редактор и импорт семейной фототеки").pack(anchor="w",pady=(2,12))
        self.status=tk.StringVar(value="Запуск локального сервера…")
        ttk.Label(frame,textvariable=self.status,wraplength=540).pack(anchor="w")
        self.open_button=ttk.Button(frame,text="Открыть редактор",command=self.open_editor,state="disabled")
        self.open_button.pack(fill="x",pady=8)
        snapshot_row=ttk.Frame(frame);snapshot_row.pack(fill="x",pady=3)
        self.snapshot_button=ttk.Button(snapshot_row,text="Снимок в папку / Drive",command=self.snapshot,state="disabled")
        self.snapshot_button.pack(side="left")
        self.restore_button=ttk.Button(snapshot_row,text="Восстановить снимок",command=self.restore_snapshot,state="disabled")
        self.restore_button.pack(side="left",padx=6)
        ttk.Separator(frame).pack(fill="x",pady=8)
        ttk.Label(frame,text="Архив для импорта").pack(anchor="w")
        self.project=ttk.Combobox(frame,state="readonly")
        self.project.pack(fill="x",pady=5)
        self.project.bind("<<ComboboxSelected>>",lambda _e:self.refresh_jobs())
        controls=ttk.Frame(frame);controls.pack(fill="x")
        self.refresh_button=ttk.Button(controls,text="Обновить архивы",command=self.refresh)
        self.refresh_button.pack(side="left")
        self.scan_button=ttk.Button(controls,text="Выбрать папку и импортировать",command=self.scan,state="disabled")
        self.scan_button.pack(side="left",padx=6)
        ttk.Label(frame,text="Сохранённые очереди").pack(anchor="w",pady=(12,2))
        self.listbox=tk.Listbox(frame,height=5,exportselection=False)
        self.listbox.pack(fill="both",expand=True)
        self.listbox.bind("<<ListboxSelect>>",lambda _e:self.buttons())
        row=ttk.Frame(frame);row.pack(fill="x",pady=6)
        self.resume_button=ttk.Button(row,text="Продолжить",command=self.resume,state="disabled")
        self.resume_button.pack(side="left")
        self.retry_button=ttk.Button(row,text="Повторить ошибки",command=lambda:self.resume(True),state="disabled")
        self.retry_button.pack(side="left",padx=6)
        self.cancel_button=ttk.Button(row,text="Остановить импорт",command=self.cancel,state="disabled")
        self.cancel_button.pack(side="left")
        self.progress=ttk.Progressbar(frame,mode="determinate")
        self.progress.pack(fill="x",pady=(5,0))
        self.server_thread.start()
        self.refresh()
        self.root.after(150,self.poll)
        self.root.after(700,self.tick)

    def serve(self):
        try:
            self.server.run(sockets=[self.sock])
        except BaseException as exc:
            self.events.put(("server_error",type(exc).__name__))
        finally:
            self.events.put(("server_stopped",None))

    def selected_project(self):
        i=self.project.current()
        return UUID(self.projects[i]["id"]) if 0<=i<len(self.projects) else None

    def selected_job(self):
        indices=self.listbox.curselection()
        return self.current_jobs[indices[0]] if indices and indices[0]<len(self.current_jobs) else None

    def refresh(self):
        if self.worker and self.worker.is_alive():
            return
        try:
            before=self.selected_project()
            self.projects=self.store.list()["projects"]
            self.project["values"]=[p["name"]+" · "+p["id"][:8] for p in self.projects]
            if self.projects:
                index=next((i for i,p in enumerate(self.projects) if p["id"]==str(before)),0)
                self.project.current(index)
            else:
                self.project.set("")
            self.refresh_jobs()
        except (StoreError,OSError) as exc:
            messagebox.showerror("FamilyTree",str(exc),parent=self.root)

    def refresh_jobs(self):
        pid=self.selected_project()
        old=self.selected_job()
        try:
            self.current_jobs=self.jobs.list(pid) if pid else []
        except (StoreError,OSError):
            self.current_jobs=[]
        self.listbox.delete(0,"end")
        for i,j in enumerate(self.current_jobs):
            status="остановлена" if j["cancelled"] else "готова" if not j["pending"] else "в очереди"
            self.listbox.insert("end",f'{j["id"][:8]} · {status} · {j["done"]}/{j["total"]} · дубли {j["duplicates"]} · ошибки {j["errors"]}')
            if old and j["id"]==old["id"]:
                self.listbox.selection_set(i)
        self.buttons()

    def buttons(self):
        active=bool(self.worker and self.worker.is_alive())
        job=self.selected_job()
        self.refresh_button.configure(state="disabled" if active or self.closing else "normal")
        self.project.configure(state="disabled" if active or self.closing else "readonly")
        self.snapshot_button.configure(state="normal" if self.selected_project() and not active and not self.closing else "disabled")
        self.restore_button.configure(state="normal" if not active and not self.closing else "disabled")
        self.scan_button.configure(state="normal" if self.selected_project() and not active and not self.closing else "disabled")
        self.resume_button.configure(state="normal" if job and job["pending"] and not active and not self.closing else "disabled")
        self.retry_button.configure(state="normal" if job and job["errors"] and not active and not self.closing else "disabled")
        self.cancel_button.configure(state="normal" if active and self.job_id and not self.closing else "disabled")

    def open_editor(self):
        if self.server.started:
            webbrowser.open(self.url)

    def snapshot(self):
        pid=self.selected_project()
        if not pid or self.worker and self.worker.is_alive():
            return
        folder=filedialog.askdirectory(parent=self.root,title="Папка для резервной копии (можно выбрать синхронизируемую)",mustexist=True)
        if not folder:
            return
        if not messagebox.askyesno("Резервная копия","Снимок содержит семейные данные, удалённые записи и оригиналы фото. Он не зашифрован и не включает Undo/Redo. Вы доверяете выбранной папке?",parent=self.root):
            return
        self.start(lambda:publish_snapshot(self.store,pid,Path(folder)),"Создание переносимого снимка…","snapshot")

    def restore_snapshot(self):
        if self.worker and self.worker.is_alive():
            return
        selected=filedialog.askopenfilename(parent=self.root,title="Выберите manifest.json снимка",filetypes=[("FamilyTree snapshot","*.manifest.json")])
        if not selected:
            return
        if not messagebox.askyesno("Восстановление","Создать новый семейный архив из выбранного снимка? Существующие проекты не будут изменены.",parent=self.root):
            return
        self.start(lambda:restore_snapshot(self.store,Path(selected)),"Проверка и восстановление снимка…","snapshot_restored")

    def scan(self):
        pid=self.selected_project()
        if not pid or self.worker and self.worker.is_alive():
            return
        folder=filedialog.askdirectory(parent=self.root,title="Выберите папку с фотографиями",mustexist=True)
        if not folder:
            return
        if not messagebox.askyesno("Импорт","Скопировать фотографии из выбранной папки и её подкаталогов? Исходные файлы не изменяются. Дубликаты активных фото будут пропущены.",parent=self.root):
            return
        def action():
            job=self.jobs.create(pid,Path(folder))
            jid=UUID(job["id"])
            self.events.put(("job",jid))
            if self.closing:
                return job
            return self.jobs.run(jid)
        self.start(action,"Сканирование папки…")

    def resume(self,retry=False):
        job=self.selected_job()
        if not job or self.worker and self.worker.is_alive():
            return
        jid=UUID(job["id"])
        self.job_id=jid
        self.start(lambda:self.jobs.run(jid,retry),"Продолжение импорта…")

    def start(self,action,status,result_kind="result"):
        self.status.set(status)
        def work():
            try:
                self.events.put((result_kind,action()))
            except Exception as exc:
                self.events.put(("error",exc.code if isinstance(exc,StoreError) else type(exc).__name__))
            finally:
                self.events.put(("finished",None))
        self.worker=threading.Thread(target=work,daemon=False)
        self.worker.start()
        self.buttons()

    def cancel(self):
        if self.job_id:
            try:
                self.jobs.cancel(self.job_id)
                self.status.set("Запрошена остановка после текущего файла")
            except (StoreError,OSError):
                self.status.set("Не удалось запросить остановку")

    def poll(self):
        try:
            while True:
                kind,value=self.events.get_nowait()
                if kind=="job":
                    self.job_id=value
                    if self.closing:
                        self.cancel()
                    self.refresh_jobs()
                elif kind=="result":
                    self.status.set(f'Обработано: {value["done"]}; дубли: {value["duplicates"]}; ошибки: {value["errors"]}. Обновите редактор.')
                elif kind=="snapshot":
                    self.status.set("Снимок записан: "+value["filename"]+". Синхронизацию проверяйте в облачном клиенте.")
                elif kind=="snapshot_restored":
                    self.status.set("Создан восстановленный архив: "+value["name"])
                    self.root.after(300,self.refresh)
                elif kind=="error":
                    self.status.set("Ошибка импорта: "+value)
                elif kind=="finished":
                    self.job_id=None
                    self.refresh_jobs()
                    self.buttons()
                elif kind in ("server_error","server_stopped") and not self.closing:
                    self.status.set("Локальный сервер остановлен")
                    self.open_button.configure(state="disabled")
        except queue.Empty:
            pass
        if not self.closing and self.server.started and str(self.open_button["state"])=="disabled":
            self.open_button.configure(state="normal")
            if not self.worker:
                self.status.set("Редактор готов. Создайте архив в браузере, затем обновите список.")
        if self.closing:
            if not self.worker or not self.worker.is_alive():
                self.server.should_exit=True
                if not self.server_thread.is_alive():
                    self.sock.close()
                    self.root.destroy()
                    return
        self.root.after(150,self.poll)

    def tick(self):
        if self.closing:
            return
        if self.job_id:
            try:
                job=self.jobs.status(self.job_id)
                self.progress.configure(maximum=max(job["total"],1),value=job["total"]-job["pending"])
                self.refresh_jobs()
            except (StoreError,OSError):
                pass
        else:
            self.buttons()
        self.root.after(700,self.tick)

    def close(self):
        if self.closing:
            return
        if self.worker and self.worker.is_alive():
            if not messagebox.askyesno("FamilyTree","Остановить импорт и закрыть? Прогресс сохранится.",parent=self.root):
                return
        self.closing=True
        self.cancel()
        self.status.set("Завершение локальных операций…")
        self.open_button.configure(state="disabled")
        self.buttons()

def main():
    parser=argparse.ArgumentParser(description="FamilyTree desktop launcher")
    parser.add_argument("--data-dir",type=Path,default=user_data_path("FamilyTree")/"projects")
    parser.add_argument("--frontend",type=Path,default=default_frontend())
    parser.add_argument("--enable-face-detection",action="store_true")
    args=parser.parse_args()
    root=tk.Tk()
    try:
        if not (args.frontend/"index.html").is_file():
            messagebox.showerror("FamilyTree","Frontend не собран. Выполните npm run build в frontend.",parent=root)
            root.destroy()
            return
        Desktop(root,args.data_dir,args.frontend,args.enable_face_detection)
        root.mainloop()
    except Exception as exc:
        messagebox.showerror("FamilyTree","Не удалось запустить приложение: "+type(exc).__name__,parent=root)
        root.destroy()

if __name__=="__main__":
    main()
