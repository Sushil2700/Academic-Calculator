#!/usr/bin/python3
"""The window. It shows ui/index.html and passes requests to a separate worker process,
so a calculation that runs too long can be stopped without freezing anything."""
import json
import multiprocessing
from collections import deque
from pathlib import Path

TIME_LIMIT = 15  # seconds


def worker(pipe):
    from modes import handle
    while True:
        try:
            request = pipe.recv()
        except (EOFError, KeyboardInterrupt):
            return
        pipe.send(handle(request))


class Worker:
    """Answers one request at a time, in order."""

    def __init__(self, glib):
        self.glib, self.waiting, self.reply = glib, deque(), None
        self.start()

    def start(self):
        self.pipe, end = multiprocessing.Pipe()
        self.process = multiprocessing.Process(target=worker, args=(end,), daemon=True)
        self.process.start()
        end.close()
        self.glib.io_add_watch(self.pipe.fileno(), self.glib.IO_IN | self.glib.IO_HUP, self.on_answer, self.pipe)

    def ask(self, request, reply):
        self.waiting.append((request, reply))
        self.next()

    def next(self):
        if self.reply is None and self.waiting:
            request, self.reply = self.waiting.popleft()
            self.timer = self.glib.timeout_add_seconds(TIME_LIMIT, self.on_timeout)
            self.pipe.send(request)

    def finish(self, answer):
        reply, self.reply = self.reply, None
        reply(answer)
        self.next()

    def on_answer(self, _fd, _condition, pipe):
        if pipe is not self.pipe:
            return False
        try:
            answer = pipe.recv()
        except EOFError:
            answer = {'error': 'The calculation stopped unexpectedly'}
            self.start()
        if self.reply:
            self.glib.source_remove(self.timer)
            self.finish(answer)
        return pipe is self.pipe

    def on_timeout(self):
        self.process.kill()
        self.start()
        self.finish({'error': 'Time Out: this takes too long to work out'})
        return False


def main():
    import gi
    gi.require_version('Gtk', '4.0')
    gi.require_version('WebKit', '6.0')
    from gi.repository import GLib, Gtk, WebKit

    def open_window(app):
        if app.get_active_window():
            app.get_active_window().present()
            return
        calculations = Worker(GLib)
        view = WebKit.WebView()
        view.get_settings().set_allow_file_access_from_file_urls(True)
        view.connect('context-menu', lambda *_: True)

        def on_message(_manager, message, reply):
            context = message.get_context()
            calculations.ask(json.loads(message.to_string()),
                             lambda answer: reply.return_value(message.new_string(context, json.dumps(answer))))
            return True

        messages = view.get_user_content_manager()
        messages.connect('script-message-with-reply-received::calc', on_message)
        messages.register_script_message_handler_with_reply('calc', None)
        view.load_uri((Path(__file__).resolve().parent / 'ui' / 'index.html').as_uri())
        window = Gtk.ApplicationWindow(application=app, title='Scientific Calculator',
                                       default_width=1060, default_height=780, child=view)
        app.view = view
        window.present()

    GLib.set_prgname('scientific-calculator')
    app = Gtk.Application(application_id='local.scientific.calculator')
    app.connect('activate', open_window)
    return app


if __name__ == '__main__':
    multiprocessing.set_start_method('spawn')
    main().run()
