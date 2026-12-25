"""
Development tool. Reads face landmarks from recorded clips with MediaPipe's face mesh, which
uses the same 478-point numbering the SmartSpectra SDK reports, and writes only the points the
yawn detector reads. It lets the detector's rules be checked against real footage on a machine
that has no SDK key. The app itself never uses MediaPipe: it reads landmarks from the SDK.

  uv run --python 3.12 --with mediapipe==0.10.21 --with opencv-python-headless \
      python tools/landmarks_from_clips.py <clips-dir> <out-dir>
"""
import json, os, sys, urllib.request
import cv2
import mediapipe as mp
from mediapipe.tasks import python as mp_python
from mediapipe.tasks.python import vision

USED = [13, 14, 61, 291, 33, 133, 159, 145, 158, 153, 263, 362, 386, 374, 385, 380, 1, 168, 152]
MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task'


def main(clips_dir, out_dir):
    os.makedirs(out_dir, exist_ok=True)
    model = os.path.join(out_dir, 'face_landmarker.task')
    if not os.path.exists(model):
        urllib.request.urlretrieve(MODEL_URL, model)
    for name in sorted(os.listdir(clips_dir)):
        if not name.endswith('.mp4'):
            continue
        out = os.path.join(out_dir, name.replace('.mp4', '.jsonl'))
        if os.path.exists(out):
            continue
        options = vision.FaceLandmarkerOptions(
            base_options=mp_python.BaseOptions(model_asset_path=model),
            running_mode=vision.RunningMode.VIDEO,
            num_faces=1,
        )
        cap = cv2.VideoCapture(os.path.join(clips_dir, name))
        fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
        n = 0
        seen = 0
        with vision.FaceLandmarker.create_from_options(options) as fl, open(out + '.tmp', 'w') as f:
            while True:
                ok, frame = cap.read()
                if not ok:
                    break
                h, w = frame.shape[:2]
                t = round(n * 1000.0 / fps)
                res = fl.detect_for_video(mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)), t)
                if res.face_landmarks:
                    lm = res.face_landmarks[0]
                    pts = {str(i): [round(lm[i].x * w, 1), round(lm[i].y * h, 1)] for i in USED}
                    seen += 1
                    f.write(json.dumps({'t': t, 'p': pts}, separators=(',', ':')) + '\n')
                else:
                    f.write(json.dumps({'t': t, 'p': None}) + '\n')
                n += 1
        os.replace(out + '.tmp', out)
        print(f'{name}: {n} frames, face in {seen}', flush=True)


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
