/* datamates.app/Contents/MacOS/datamates — 꾸러미 안의 파이썬으로 desktop.app 을 켠다.
   셸 스크립트가 아니라 실행 파일인 이유: 파이썬을 따로 띄우면 Dock 과 메뉴에 «Python» 으로 나온다. */
#include <dlfcn.h>
#include <libgen.h>
#include <mach-o/dyld.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/param.h>

int main(void) {
  char exe[MAXPATHLEN], real[MAXPATHLEN], res[MAXPATHLEN], buf[MAXPATHLEN * 2];
  uint32_t n = sizeof exe;
  if (_NSGetExecutablePath(exe, &n) || !realpath(exe, real)) return 1;
  snprintf(res, sizeof res, "%s/../Resources", dirname(real));
  if (!realpath(res, real)) return 1;
#define SET(name, fmt) (snprintf(buf, sizeof buf, fmt, real), setenv(name, buf, 1))
  SET("PYTHONHOME", "%s/python");
  SET("PYTHONPATH", "%s/app");
  SET("DATAMATES_PYTHON", "%s/python/bin/python3.12");
  SET("DATAMATES_DUCKDB_EXT", "%s/duckdb_ext");
  setenv("PYTHONDONTWRITEBYTECODE", "1", 1); /* 꾸러미 안에 쓰면 서명이 깨진다 */
  setenv("PYTHONUTF8", "1", 1);
  setenv("PYTHONNOUSERSITE", "1", 1);
  snprintf(buf, sizeof buf, "%s/python/lib/libpython3.12.dylib", real);
  void *lib = dlopen(buf, RTLD_NOW | RTLD_GLOBAL);
  int (*run)(int, char **) = lib ? (int (*)(int, char **))dlsym(lib, "Py_BytesMain") : NULL;
  if (!run) { fprintf(stderr, "%s\n", dlerror()); return 1; }
  char *argv[] = {"datamates", "-m", "desktop.app", NULL};
  return run(3, argv);
}
