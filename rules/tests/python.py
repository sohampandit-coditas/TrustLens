# Cases for rules/python.yaml. `ruleid` must be reported, `ok` must not.
# ruff: noqa
import os
import pickle
import shlex
import subprocess

import requests
import yaml


def code(request):
    value = request.POST.get("expression")
    # ruleid: tl.py.code-injection
    eval(value)
    # ok: tl.py.code-injection
    eval("1 + 1")
    # ok: tl.py.code-injection
    eval(str(int(value)))


def command(request):
    domain = request.args.get("domain")
    full = "nslookup {}".format(domain)
    # ruleid: tl.py.command-injection
    subprocess.Popen(full, shell=True)
    # ok: tl.py.command-injection
    subprocess.Popen(["nslookup", domain])
    # ok: tl.py.command-injection
    os.system("nslookup " + shlex.quote(domain))


def sql(request, cursor):
    name = request.form["name"]
    # ruleid: tl.py.sql-injection
    cursor.execute("SELECT * FROM users WHERE name = '" + name + "'")
    # ok: tl.py.sql-injection
    cursor.execute("SELECT * FROM users WHERE name = ?", (name,))


def fetch(request):
    url = request.POST["url"]
    # ruleid: tl.py.ssrf
    requests.get(url)
    # ok: tl.py.ssrf
    requests.get("https://example.com")


def read(request):
    name = request.GET["file"]
    # ruleid: tl.py.path-traversal
    open(name)
    # ok: tl.py.path-traversal
    open(os.path.basename(name))


def go(request, redirect):
    # ruleid: tl.py.open-redirect
    redirect(request.GET["next"])
    # ok: tl.py.open-redirect
    redirect("/home")


def load(request):
    data = request.data
    # ruleid: tl.py.deserialisation
    pickle.loads(data)
    # ruleid: tl.py.deserialisation
    yaml.load(data, Loader=yaml.Loader)
    # ok: tl.py.deserialisation
    yaml.load(data, Loader=yaml.SafeLoader)


def page(request, render_template_string):
    title = request.form["title"]
    # ruleid: tl.py.template-injection
    render_template_string("<h1>" + title + "</h1>")
    # ok: tl.py.template-injection
    render_template_string("<h1>{{ title }}</h1>", title=title)


def loop(ids, User):
    for user_id in ids:
        # ruleid: tl.py.query-in-loop
        User.objects.get(id=user_id)
    # ok: tl.py.query-in-loop
    User.objects.filter(id__in=ids)


async def awaits(ids, load, gather):
    for item in ids:
        # ruleid: tl.py.await-in-loop
        await load(item)
    # ok: tl.py.await-in-loop
    await gather(*[load(item) for item in ids])


def everything(request, render, User):
    # ruleid: tl.py.unbounded-query
    return render(request, "users.html", {"users": User.objects.all()})


def some(request, render, User):
    # ok: tl.py.unbounded-query
    return render(request, "users.html", {"users": User.objects.all()[:50]})
