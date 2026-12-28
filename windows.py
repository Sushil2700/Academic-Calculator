"""The window on Windows and macOS, where GTK's WebKit is not available. It shows the same page with pywebview."""
import multiprocessing
import os
import socket
import sys
import threading
import time

from calculator import TIME_LIMIT, worker


class Worker:
    def __init__(self):
        self.lock = threading.Lock()
        self.start()

    def start(self):
        self.pipe, end = multiprocessing.Pipe()
        self.process = multiprocessing.Process(target=worker, args=(end,), daemon=True)
        self.process.start()
        end.close()

    def ask(self, request):
        with self.lock:
            try:
                self.pipe.send(request)
                if self.pipe.poll(TIME_LIMIT):
                    return self.pipe.recv()
                error = 'Time Out: this takes too long to work out'
            except (EOFError, OSError):
                error = 'The calculation stopped unexpectedly'
            self.process.kill()
            self.start()
            return {'error': error}


def check(window):
    """--check tests a package: the page works something out, and the exit code says whether it could."""
    for _ in range(60):
        time.sleep(1)
        if window.evaluate_js(r"selected?.latex ?? (run('\\frac{1}{3}+1'), '')") == r'\frac{4}{3}':
            print('It works', flush=True)
            os._exit(0)
    os._exit(1)


def main():
    import json
    import webview
    calculations = Worker()
    # The web server inside pywebview looks up its own name, and a Mac then asks to search the local network
    socket.getfqdn = lambda name='': name

    def calc(request):
        return json.dumps(calculations.ask(json.loads(request)))

    window = webview.create_window('Scientific Calculator', 'ui/index.html', width=1080, height=800)
    window.expose(calc)
    webview.start(check if '--check' in sys.argv else None, window,
                  gui='edgechromium' if sys.platform == 'win32' else None, private_mode=False)  # not private, so the page's saved state is kept


if __name__ == '__main__':
    multiprocessing.freeze_support()
    main()
