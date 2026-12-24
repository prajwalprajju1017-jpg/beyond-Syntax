"""Safe read-only Python AST tree extractor (never executes user code)."""
import ast
import json
import sys


def node_label(node: ast.AST) -> str:
    cls = type(node).__name__
    if isinstance(node, ast.FunctionDef):
        return f"def {node.name}()"
    if isinstance(node, ast.AsyncFunctionDef):
        return f"async def {node.name}()"
    if isinstance(node, ast.ClassDef):
        return f"class {node.name}"
    if isinstance(node, ast.Name):
        return f"Name: {node.id}"
    if isinstance(node, ast.Constant):
        rep = repr(node.value)
        return f"Const: {rep[:18]}"
    if isinstance(node, ast.Call):
        if isinstance(node.func, ast.Name):
            return f"Call: {node.func.id}()"
        if isinstance(node.func, ast.Attribute):
            return f"Call: .{node.func.attr}()"
        return "Call()"
    if isinstance(node, ast.Attribute):
        return f".{node.attr}"
    if isinstance(node, ast.BinOp):
        return f"BinOp ({type(node.op).__name__})"
    if isinstance(node, ast.Compare):
        ops = ", ".join(type(o).__name__ for o in node.ops)
        return f"Compare ({ops})"
    if isinstance(node, ast.Assign):
        targets = ", ".join(ast.unparse(t) for t in node.targets) if hasattr(ast, "unparse") else "="
        return f"Assign: {targets[:18]}"
    if isinstance(node, ast.AugAssign):
        return f"AugAssign ({type(node.op).__name__}=)"
    if isinstance(node, ast.If):
        return "If"
    if isinstance(node, ast.For):
        return "For Loop"
    if isinstance(node, ast.While):
        return "While Loop"
    if isinstance(node, ast.Return):
        return "Return"
    if isinstance(node, ast.Subscript):
        return "Subscript []"
    if isinstance(node, ast.List):
        return f"List [{len(node.elts)}]"
    if isinstance(node, ast.Dict):
        return f"Dict {{{len(node.keys)}}}"
    if isinstance(node, ast.Tuple):
        return f"Tuple ({len(node.elts)})"
    if isinstance(node, ast.Import):
        return "Import"
    if isinstance(node, ast.ImportFrom):
        return f"From {node.module or ''}"
    return cls


def node_kind(node: ast.AST) -> str:
    if isinstance(node, (ast.Module,)):
        return "module"
    if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef, ast.Lambda)):
        return "definition"
    if isinstance(node, (ast.For, ast.AsyncFor, ast.While, ast.If, ast.Try, ast.With)):
        return "control"
    if isinstance(node, (ast.Assign, ast.AugAssign, ast.AnnAssign, ast.Return, ast.Expr)):
        return "statement"
    if isinstance(node, (ast.Call, ast.BinOp, ast.UnaryOp, ast.BoolOp, ast.Compare, ast.Subscript)):
        return "expression"
    return "symbol"


SKIP_TYPES = (ast.Load, ast.Store, ast.Del, ast.Add, ast.Sub, ast.Mult, ast.Div, ast.Mod,
              ast.Pow, ast.FloorDiv, ast.Eq, ast.NotEq, ast.Lt, ast.LtE, ast.Gt, ast.GtE,
              ast.And, ast.Or, ast.Not, ast.USub, ast.UAdd, ast.alias, ast.arguments, ast.arg)


def extract_tree(code: str, max_nodes: int = 48):
    try:
        tree = ast.parse(code)
    except SyntaxError as exc:
        return {
            "valid": False,
            "error": f"SyntaxError (line {exc.lineno}): {exc.msg}",
            "nodes": [],
            "edges": [],
            "totalAstNodes": 0,
        }

    lines = code.splitlines()
    nodes = []
    edges = []
    counter = 0

    def visit(node: ast.AST, parent_id: str | None, depth: int):
        nonlocal counter
        if counter >= max_nodes or depth > 6:
            return
        if isinstance(node, SKIP_TYPES):
            return

        node_id = f"ast_{counter}"
        counter += 1
        lineno = getattr(node, "lineno", None)
        end_lineno = getattr(node, "end_lineno", lineno)
        col = getattr(node, "col_offset", None)
        end_col = getattr(node, "end_col_offset", None)
        snippet = ""
        if isinstance(lineno, int) and 1 <= lineno <= len(lines):
            snippet = lines[lineno - 1].strip()[:80]

        children = [c for c in ast.iter_child_nodes(node) if not isinstance(c, SKIP_TYPES)]
        nodes.append({
            "id": node_id,
            "parentId": parent_id,
            "type": type(node).__name__,
            "kind": node_kind(node),
            "label": node_label(node),
            "depth": depth,
            "line": lineno,
            "endLine": end_lineno,
            "column": col + 1 if isinstance(col, int) else None,
            "endColumn": end_col + 1 if isinstance(end_col, int) else None,
            "codeLine": snippet,
            "childCount": len(children),
        })
        if parent_id is not None:
            edges.append({"from": parent_id, "to": node_id})

        for child in children:
            if counter >= max_nodes:
                break
            visit(child, node_id, depth + 1)

    visit(tree, None, 0)
    return {
        "valid": True,
        "error": None,
        "nodes": nodes,
        "edges": edges,
        "totalAstNodes": counter,
    }


def main():
    raw = sys.stdin.read()
    try:
        payload = json.loads(raw) if raw.strip() else {}
    except json.JSONDecodeError:
        payload = {"code": raw}
    code = str(payload.get("code") or "")
    if not code.strip():
        print(json.dumps({"valid": False, "error": "No source code provided.", "nodes": [], "edges": [], "totalAstNodes": 0}))
        return
    result = extract_tree(code)
    print(json.dumps(result))


if __name__ == "__main__":
    main()
