"""Optional local face-region detector, not an identity recognizer.
No embeddings, names, tracking, remote service or model downloads.
Reference: https://docs.opencv.org/4.12.0/d1/de5/classcv_1_1CascadeClassifier.html
"""
import threading
from pathlib import Path
from .storage import StoreError

LOCK=threading.Lock()
MAX_REGIONS=100

def detect_faces(preview: bytes):
    if not LOCK.acquire(blocking=False):
        raise StoreError("detector_busy","Another detection is in progress",409)
    try:
        try:
            import cv2
            import numpy as np
        except (ImportError,OSError) as exc:
            raise StoreError("detector_unavailable","Install the optional detection dependency group",503) from exc
        image=cv2.imdecode(np.frombuffer(preview,dtype=np.uint8),cv2.IMREAD_GRAYSCALE)
        if image is None or image.ndim!=2:
            raise StoreError("detector_image","Invalid photo preview",422)
        height,width=image.shape
        if not 0<height<=1000 or not 0<width<=1000:
            raise StoreError("detector_image","Preview is outside supported bounds",422)
        model_path=Path(cv2.data.haarcascades)/"haarcascade_frontalface_default.xml"
        if not model_path.is_file():
            raise StoreError("detector_unavailable","Local cascade model is missing",503)
        classifier=cv2.CascadeClassifier(str(model_path))
        if classifier.empty():
            raise StoreError("detector_unavailable","Cannot load local cascade model",503)
        gray=cv2.equalizeHist(image)
        minimum=max(18,min(width,height)//30)
        rects=classifier.detectMultiScale(gray,scaleFactor=1.12,minNeighbors=5,minSize=(minimum,minimum))
        regions=[]
        for x,y,w,h in sorted(rects,key=lambda r:int(r[2])*int(r[3]),reverse=True)[:MAX_REGIONS]:
            left=max(0,int(x));top=max(0,int(y))
            right=min(width,int(x)+int(w));bottom=min(height,int(y)+int(h))
            if right>left and bottom>top:
                regions.append({"x":left/width,"y":top/height,"width":(right-left)/width,"height":(bottom-top)/height})
        return {"regions":regions,"method":"opencv-frontal-cascade","identity_inference":False}
    finally:
        LOCK.release()
