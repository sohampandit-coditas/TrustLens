"""Which packages a file asks for, from Tree-sitter. Only the names."""

from tree_sitter import Node

from runner.inventory.symbols import parser_for


def imports(grammar: str, source: bytes) -> set[str]:
    """Top-level names: `a` for `import a.b`, `@scope/name` for `require('@scope/name/x')`."""
    found: set[str] = set()
    stack: list[Node] = [parser_for(grammar).parse(source).root_node]
    while stack:
        node = stack.pop()
        stack.extend(node.named_children)
        for name in _named_by(grammar, node):
            top = _top(grammar, name)
            if top:
                found.add(top[:200])
    return found


def _named_by(grammar: str, node: Node) -> list[str]:
    if grammar == "python":
        if node.type == "import_statement":
            return [
                _text(child.child_by_field_name("name") or child)
                for child in node.named_children
                if child.type in ("dotted_name", "aliased_import")
            ]
        if node.type == "import_from_statement":
            module = node.child_by_field_name("module_name")
            return [_text(module)] if module is not None else []
        return []
    if node.type in ("import_statement", "export_statement"):
        source = node.child_by_field_name("source")
        return [_text(source).strip("'\"`")] if source is not None else []
    if node.type == "call_expression":
        function = node.child_by_field_name("function")
        arguments = node.child_by_field_name("arguments")
        if function is None or arguments is None or _text(function) not in ("require", "import"):
            return []
        return [_text(a).strip("'\"`") for a in arguments.named_children[:1] if a.type == "string"]
    return []


def _top(grammar: str, name: str) -> str:
    if grammar == "python":
        return "" if name.startswith(".") else name.split(".")[0]
    if name.startswith((".", "/")):
        return ""
    parts = name.removeprefix("node:").split("/")
    return "/".join(parts[:2]) if name.startswith("@") else parts[0]


def _text(node: Node) -> str:
    return (node.text or b"").decode("utf-8", errors="replace")
