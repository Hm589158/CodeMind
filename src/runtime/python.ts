/**
 * Runs the program as `python main.py` would: its own `__main__` namespace, exact output, input() that
 * shows its question and the answer, tracebacks that show only the program's own lines.
 */
export const PY_RUN = `
import sys, builtins, random, traceback, linecache

class _CMNeedInput(BaseException):
    pass

class _CMOut:
    encoding = 'utf-8'
    errors = 'strict'
    def __init__(self, w):
        self._w = w
    def write(self, s):
        s = str(s)
        self._w(s)
        return len(s)
    def writelines(self, lines):
        for l in lines:
            self.write(l)
    def flush(self):
        pass
    def isatty(self):
        return False

_cm_answers = list(__cm_stdin)

def _cm_read():
    if _cm_answers:
        v = _cm_answers.pop(0)
        sys.stdout.write(v + '\\n')
        return v
    if __cm_interactive:
        __cm_need()
        raise _CMNeedInput()
    return None

def _cm_input(prompt=''):
    sys.stdout.write(str(prompt))
    v = _cm_read()
    if v is None:
        raise EOFError('EOF when reading a line')
    return v

class _CMIn:
    encoding = 'utf-8'
    def readline(self, *a):
        v = _cm_read()
        return '' if v is None else v + '\\n'
    def read(self, *a):
        out = []
        while _cm_answers:
            out.append(_cm_read() + '\\n')
        return ''.join(out)
    def readlines(self, *a):
        return self.read().splitlines(True)
    def __iter__(self):
        while True:
            l = self.readline()
            if not l:
                return
            yield l
    def isatty(self):
        return False

_cm_saved = (sys.stdout, sys.stderr, sys.stdin, builtins.input)
sys.stdout = _CMOut(__cm_write)
sys.stderr = _CMOut(__cm_write)
sys.stdin = _CMIn()
builtins.input = _cm_input
random.seed(__cm_seed)
linecache.cache[__cm_file] = (len(__cm_src), None, __cm_src.splitlines(True), __cm_file)
__cm_error = None
__cm_ns = {'__name__': '__main__', '__file__': __cm_file, '__builtins__': builtins}
try:
    __cm_code = compile(__cm_src, __cm_file, 'exec')
    if __cm_trace:
        sys.settrace(__cm_tr)
    try:
        exec(__cm_code, __cm_ns)
    finally:
        sys.settrace(None)
except _CMNeedInput:
    pass
except SystemExit as e:
    if isinstance(e.code, str):
        __cm_error = e.code
    elif e.code not in (None, 0):
        __cm_error = 'Exited with code ' + str(e.code)
except BaseException as e:
    te = traceback.TracebackException(type(e), e, e.__traceback__)
    def _cm_own(t):
        while t is not None:
            t.stack = traceback.StackSummary.from_list([f for f in t.stack if f.filename == __cm_file])
            t = t.__cause__ or t.__context__
    _cm_own(te)
    __cm_error = ''.join(te.format()).rstrip()
finally:
    sys.stdout, sys.stderr, sys.stdin, builtins.input = _cm_saved
`;
