"""The plain words for each kind of thing TrustLens reports, and which scanner rule means it."""

from dataclasses import dataclass


@dataclass(frozen=True)
class Kind:
    title: str
    what: str
    why: str
    fix: str
    #: For a problem: critical, high, medium or low.
    severity: str = "medium"
    #: Used when only a pattern matched, so nothing shows the value can be chosen by a user.
    maybe_title: str = ""
    maybe_what: str = ""


SECURITY = {
    "code-injection": Kind(
        "User input runs as code",
        "A value that a user sends is run as program code on the server.",
        "Anyone who can send that value can run their own code on your server, read its data "
        "and take it over.",
        "Do not run text as code. Read numbers with a number parser and other data with a "
        "data parser such as JSON.",
        "critical",
        "Text is run as code",
        "Code is built from a string and run. We could not tell whether a user can change it.",
    ),
    "command-injection": Kind(
        "User input runs as a system command",
        "A value that a user sends becomes part of a command that the server runs.",
        "Anyone who can send that value can run other commands on your server.",
        "Pass the program and its arguments as a list, without a shell, and allow only the "
        "values you expect.",
        "critical",
        "A command is run through the shell",
        "A command is run through a shell. We could not tell whether a user can change it.",
    ),
    "sql-injection": Kind(
        "User input is built into a database query",
        "A value that a user sends is joined into the text of a query.",
        "Anyone who can send that value can read or change data they should not.",
        "Use a parameterised query: keep the SQL fixed and pass the values separately.",
        "high",
        "A query is built from a string",
        "A query is assembled as text. We could not tell whether a user can change it.",
    ),
    "nosql-injection": Kind(
        "User input becomes a database script",
        "A value that a user sends is run by the database as script.",
        "Anyone who can send that value can read other people's records or stall the database.",
        "Do not use $where with user input. Match on fields, and check the type of each value.",
        "high",
    ),
    "nosql-where": Kind(
        "A database script is assembled from values",
        "A $where script is put together from variables.",
        "If any of them comes from a user, the user can run script inside the database.",
        "Replace $where with a normal field query, or check that every value is a number.",
        "medium",
        "A database script is assembled from values",
        "A $where script is put together from variables. We could not trace where they come from.",
    ),
    "template-injection": Kind(
        "User input becomes part of a page template",
        "A value that a user sends is compiled as a server-side template.",
        "Template languages can run code, so the user can run code on your server.",
        "Keep the template fixed and pass the value into it as data.",
        "critical",
    ),
    "deserialisation": Kind(
        "Data from a user is loaded as objects",
        "Data that a user controls is turned back into program objects.",
        "Loading such data can run any code the sender put in it.",
        "Use a data-only format such as JSON, or a safe loader such as yaml.safe_load.",
        "critical",
        "Data is loaded with a loader that can run code",
        "A loader that can run code is used. We could not tell whether a user supplies the data.",
    ),
    "ssrf": Kind(
        "The server fetches any address a user gives",
        "A value that a user sends decides which address the server requests.",
        "A user can make your server reach internal services that they cannot reach themselves.",
        "Allow only a fixed list of hosts, and refuse addresses inside your own network.",
        "medium",
    ),
    "open-redirect": Kind(
        "A link can send people to any site",
        "A value that a user sends decides where the browser is redirected.",
        "Someone can send a link to your site that lands people on a fake one.",
        "Redirect only to paths on your own site, or to a fixed list of addresses.",
        "medium",
    ),
    "path-traversal": Kind(
        "A user can choose which file is opened",
        "A value that a user sends becomes part of a file path.",
        "Someone can ask for files outside the folder you meant, such as settings or keys.",
        "Keep only the file name, and check the final path stays inside the intended folder.",
        "high",
    ),
    "xss": Kind(
        "User input is written into a page unescaped",
        "A value that a user sends is put into a response as it is.",
        "It can run script in another person's browser and act as them.",
        "Escape the value, or render it through a template that escapes by default.",
        "medium",
        "Text is marked as safe HTML",
        "Text is marked so that it is not escaped. We could not tell where it comes from.",
    ),
    "hardcoded-secret": Kind(
        "A password or key is written in the code",
        "A secret value is stored in a file of the repository.",
        "Anyone who can read the code can use it, and it stays in the history after removal.",
        "Change the secret, then load it from the environment or a secret store.",
        "high",
        "Something that looks like a password or key is in the code",
        "A value looks like a secret. It may be an example or a test value.",
    ),
    "debug-on": Kind(
        "Debug mode is switched on",
        "The web application is started with its debugger enabled.",
        "The debugger shows internal details and can let a visitor run code.",
        "Turn debug off, and read it from the environment so it is only on while developing.",
        "high",
    ),
    "tls-off": Kind(
        "Certificate checking is switched off",
        "A secure connection is made without checking who is at the other end.",
        "Someone on the network can pretend to be that server and read or change the traffic.",
        "Leave certificate checking on. Add your own certificate authority if you need one.",
        "high",
    ),
    "weak-hash": Kind(
        "A weak hash is used",
        "MD5 or SHA-1 is used to hash data.",
        "For passwords or signatures these can be broken quickly.",
        "Use bcrypt, scrypt or Argon2 for passwords, and SHA-256 or better elsewhere.",
        "medium",
    ),
    "weak-random": Kind(
        "Randomness that can be guessed",
        "A random number generator meant for simulations is used.",
        "If the value protects something, such as a token or a code, it can be predicted.",
        "Use the secrets module or the platform's secure generator for anything secret.",
        "low",
    ),
    "weak-cipher": Kind(
        "Old or weak encryption is used",
        "An outdated cipher, mode or protocol version is used.",
        "Data protected with it can be read more easily than you expect.",
        "Use TLS 1.2 or later and a modern authenticated cipher such as AES-GCM.",
        "medium",
    ),
    "unsafe-xml": Kind(
        "XML is read with a parser that can be abused",
        "XML is parsed with a library that does not protect against hostile documents.",
        "A crafted document can read local files or exhaust memory.",
        "Use a hardened parser such as defusedxml, and keep external entities off.",
        "medium",
    ),
    "bind-all": Kind(
        "The server listens on every network interface",
        "The application accepts connections from any address.",
        "On a shared or public network, others can reach it directly.",
        "Listen on 127.0.0.1 unless the server must be reachable from outside.",
        "low",
    ),
    "temp-file": Kind(
        "A fixed temporary file is used",
        "A predictable path in a shared temporary folder is used.",
        "Another user on the machine can read or replace the file.",
        "Create temporary files with the tempfile module.",
        "low",
    ),
    "no-timeout": Kind(
        "A network request has no time limit",
        "A request is made without a timeout.",
        "If the other side stops answering, your server waits and can run out of workers.",
        "Set a timeout on every outgoing request.",
        "low",
    ),
    "file-permissions": Kind(
        "A file is made readable or writable by everyone",
        "Very open file permissions are set.",
        "Other users on the machine can read or change the file.",
        "Give only the owner the rights that are needed.",
        "medium",
    ),
    "unsafe-archive": Kind(
        "An archive is unpacked without checking its paths",
        "Files are extracted using the names inside the archive.",
        "A crafted archive can write outside the folder you meant.",
        "Check every member's path before extracting, or use a safe extraction filter.",
        "medium",
    ),
    "plain-protocol": Kind(
        "An unencrypted protocol is used",
        "Telnet, FTP or an unchecked SSH host is used.",
        "Passwords and data can be read or redirected on the way.",
        "Use SSH or TLS, and verify the host's key.",
        "medium",
    ),
}


@dataclass(frozen=True)
class Speedup:
    title: str
    what: str
    why: str
    fix: str
    #: large, moderate or small. Nothing is measured.
    effect: str


FASTER = {
    "query-in-loop": Speedup(
        "A query or request runs once for every item",
        "A database query or network call is made inside a loop.",
        "Each round waits for its own trip, so the time grows with the number of items.",
        "Fetch everything needed in one query or request, then loop over the results.",
        "large",
    ),
    "await-in-loop": Speedup(
        "Calls wait for each other one by one",
        "Something is awaited inside a loop, one item at a time.",
        "Calls that do not depend on each other could run together.",
        "Start them together, for example with Promise.all, asyncio.gather or Task.WhenAll.",
        "moderate",
    ),
    "blocking-call": Speedup(
        "A call holds up other requests",
        "A blocking call is made where the server should stay free to work.",
        "Other requests wait until it finishes.",
        "Use the asynchronous version of the call, or move the work out of the request.",
        "moderate",
    ),
    "unbounded-query": Speedup(
        "A whole table is returned at once",
        "A query with no limit returns its rows to the user.",
        "It gets slower and heavier as the data grows.",
        "Return one page at a time.",
        "moderate",
    ),
    "needless-work": Speedup(
        "A list is built or copied for nothing",
        "The code does more work than it needs to produce the same result.",
        "It costs time and memory each time it runs.",
        "Use a comprehension, or iterate directly without making a copy.",
        "small",
    ),
    "unused-package": Speedup(
        "A package is listed but never imported",
        "No file imports this package.",
        "It makes installs larger and slower, and adds code that could have vulnerabilities.",
        "Remove it if nothing loads it by name, such as a plugin or a build tool.",
        "small",
    ),
}

#: Bandit and Ruff number the same Python checks alike: B307 is S307.
PYTHON_CHECKS = {
    102: "code-injection",
    103: "file-permissions",
    104: "bind-all",
    105: "hardcoded-secret",
    106: "hardcoded-secret",
    107: "hardcoded-secret",
    108: "temp-file",
    113: "no-timeout",
    201: "debug-on",
    202: "unsafe-archive",
    301: "deserialisation",
    302: "deserialisation",
    303: "weak-hash",
    304: "weak-cipher",
    305: "weak-cipher",
    307: "code-injection",
    308: "xss",
    311: "weak-random",
    312: "plain-protocol",
    313: "unsafe-xml",
    314: "unsafe-xml",
    315: "unsafe-xml",
    316: "unsafe-xml",
    317: "unsafe-xml",
    318: "unsafe-xml",
    319: "unsafe-xml",
    320: "unsafe-xml",
    321: "plain-protocol",
    323: "tls-off",
    324: "weak-hash",
    501: "tls-off",
    502: "weak-cipher",
    503: "weak-cipher",
    504: "weak-cipher",
    506: "deserialisation",
    507: "plain-protocol",
    601: "command-injection",
    602: "command-injection",
    604: "command-injection",
    605: "command-injection",
    608: "sql-injection",
    610: "sql-injection",
    611: "sql-injection",
    701: "xss",
    702: "xss",
    703: "xss",
}
#: Matches that are certain on their face: the setting is there, whatever the data does.
CERTAIN_CHECKS = frozenset({201, 501})
#: Style notes, not weaknesses: asserts, swallowed errors, imports and relative program names.
QUIET_CHECKS = frozenset({101, 110, 112, 603, 606, 607, *range(400, 500)})

#: Ruff's own speed rules.
RUFF_FASTER = {
    **{f"ASYNC{n}": "blocking-call" for n in (210, 212, 220, 221, 222, 230, 240, 250, 251)},
    **{f"PERF{n}": "needless-work" for n in (101, 102, 401, 402, 403)},
}

#: Gitleaks rules that guess from the shape of a value, not from a provider's own format.
GUESSING_SECRET_RULES = frozenset({"generic-api-key", "curl-auth-header", "curl-auth-user"})
#: Container advice that is not about security.
QUIET_CONFIG = frozenset({"DS-0026"})
