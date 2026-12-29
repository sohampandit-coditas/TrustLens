"""Functions and classes by line, from Tree-sitter."""

from functools import cache

import tree_sitter_c_sharp
import tree_sitter_javascript
import tree_sitter_python
import tree_sitter_typescript
from tree_sitter import Language, Node, Parser

GRAMMARS = {
    "python": tree_sitter_python.language,
    "javascript": tree_sitter_javascript.language,
    "typescript": tree_sitter_typescript.language_typescript,
    "tsx": tree_sitter_typescript.language_tsx,
    "csharp": tree_sitter_c_sharp.language,
}
KINDS = {
    "function_definition": "function",
    "function_declaration": "function",
    "method_definition": "function",
    "method_declaration": "function",
    "constructor_declaration": "function",
    "local_function_statement": "function",
    "class_definition": "class",
    "class_declaration": "class",
    "interface_declaration": "class",
    "struct_declaration": "class",
    "record_declaration": "class",
}
#: `const load = async () => {}` names a function too.
ASSIGNED = ("arrow_function", "function_expression")


@cache
def parser_for(grammar: str) -> Parser:
    return Parser(Language(GRAMMARS[grammar]()))


def symbols(grammar: str, source: bytes) -> list[dict]:
    """[{name, kind, start_line, end_line}], in file order."""
    found = []
    # A stack, not recursion: a hostile file can nest deeper than Python allows.
    stack: list[Node] = [parser_for(grammar).parse(source).root_node]
    while stack:
        node = stack.pop()
        stack.extend(reversed(node.named_children))
        kind = KINDS.get(node.type)
        holder = node
        if node.type == "variable_declarator":
            value = node.child_by_field_name("value")
            if value is not None and value.type in ASSIGNED:
                kind, holder = "function", value
        name = node.child_by_field_name("name")
        if kind and name is not None and name.text:
            found.append(
                {
                    "name": name.text.decode("utf-8", errors="replace")[:200],
                    "kind": kind,
                    "start_line": node.start_point.row + 1,
                    "end_line": holder.end_point.row + 1,
                }
            )
    return found
