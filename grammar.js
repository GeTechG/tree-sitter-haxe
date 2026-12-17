// @ts-check
/// <reference types="tree-sitter-cli/dsl" />

const PREC = {
  CONTROL: 0,
  ASSIGN: 1,
  TERNARY: 2,
  NULL_COALESCE: 3,
  LOGICAL_OR: 4,
  LOGICAL_AND: 5,
  BIT_OR: 6,
  BIT_XOR: 7,
  BIT_AND: 8,
  EQUALITY: 10,
  COMPARE: 10,
  IS: 10,
  IN: 10,
  SHIFT: 13,
  ADD: 14,
  MULTIPLY: 15,
  RANGE: 16,
  // Prefix operators bind looser than field access, indexing and calls, so
  // `-a.b` is `-(a.b)` and `!a.b()` is `!(a.b())`, but tighter than any
  // binary operator, so `-a * b` is still `(-a) * b`.
  UNARY: 17,
  POSTFIX: 18,
  PRIMARY: 19,
  CALL: 20,
  // BLOCK: 26,
  OBJECT_DECL: 27,
  TYPE_ANNOTATION: 29,
  TYPE_PARAMS: 31,
  CONDITIONAL: 1001,
  MACRO: -1,
};

/**
 * @param {string|Rule} sep - The separator token or rule
 * @param {Rule} rule - The element rule
 * @returns {Rule}
 */
function sep1(sep, rule) {
  return seq(rule, repeat(seq(sep, rule)));
}
/**
 * @param {string|Rule} sep
 * @param {Rule} rule
 * @returns {Rule}
 */
function sep(sep, rule) {
  return optional(sep1(sep, rule));
}
/** @param {Rule} rule @returns {Rule} */
const commaSep1 = (rule) => sep1(",", rule);
/** @param {Rule} rule @returns {Rule} */
const commaSep = (rule) => sep(",", rule);
/** @param {Rule} rule @returns {Rule} */
const dotSep1 = (rule) => sep1(".", rule);

// Not `as`: Haxe only treats it as a keyword in `import a.B as C`.
const RESERVED_KEYWORDS = [
  "abstract",
  "break",
  "case",
  "cast",
  "catch",
  "class",
  "continue",
  "default",
  "do",
  "dynamic",
  "else",
  "enum",
  "extends",
  "extern",
  "false",
  "final",
  "for",
  "function",
  "if",
  "implements",
  "import",
  "in",
  "inline",
  "interface",
  "macro",
  "new",
  "null",
  "operator",
  "overload",
  "override",
  "package",
  "private",
  "public",
  "return",
  "static",
  "super",
  "switch",
  "this",
  "throw",
  "true",
  "try",
  "typedef",
  "untyped",
  "using",
  "var",
  "while",
];

const EXPR_START_KEYWORDS = [
  "break",
  "cast",
  "continue",
  "do",
  "false",
  "final",
  "for",
  "function",
  "if",
  "inline",
  "macro",
  "new",
  "null",
  "return",
  "super",
  "switch",
  "this",
  "throw",
  "true",
  "try",
  "untyped",
  "var",
  "while",
];

/**
 * A comma-separated list (trailing comma allowed) in which a conditional may
 * stand between elements and bring its own commas: `[#if a 1, #end 2]`.
 * @param {GrammarSymbols<string>} $
 * @param {Rule} rule
 * @returns {Rule}
 */
function condList($, rule) {
  return seq(
    repeat(
      choice(
        seq(rule, ","),
        // The comma may also follow the conditional, when every branch gives
        // an element: `{#if a x: 1 #else y: 2 #end, z: 3}`.
        seq(alias($._expr_conditional, $.conditional), optional(",")),
      ),
    ),
    optional(rule),
  );
}

/**
 * `head`, then the rest of the catches of a `try`. After `head` the `try` may
 * end: `catch` always continues it, and at `#if` the parser tries both, since
 * only the branch tells whether the conditional holds catches.
 * @param {GrammarSymbols<string>} $
 * @param {Rule} head
 * @returns {Rule}
 */
function tryTail($, head) {
  return choice(
    head,
    prec(1, seq(head, $._catches)),
    seq(head, $._catch_conditionals),
  );
}

/**
 * @param {GrammarSymbols<string>} $
 * @param {Rule} body
 * @param {Rule} elseif
 * @param {Rule} else_
 * @returns {Rule}
 */
function conditional($, body, elseif, else_) {
  return prec.right(
    PREC.CONDITIONAL,
    seq(
      "#if",
      $._compile_condition_head,
      repeat(body),
      repeat(elseif),
      optional(else_),
      $.conditional_end,
    ),
  );
}

/** @param {GrammarSymbols<string>} $ @returns {Rule} */
const varModifier = ($) =>
  choice(
    $.visibility,
    "abstract",
    "dynamic",
    "extern",
    "inline",
    "macro",
    "overload",
    "override",
    "static",
  );
/** @param {GrammarSymbols<string>} $ @returns {Rule} */
const methodModifier = ($) =>
  choice(
    $.visibility,
    "macro",
    "dynamic",
    "inline",
    "override",
    "abstract",
    "extern",
    "final",
    "overload",
    "static",
  );

/**
 * @param {GrammarSymbols<string>} $
 * @param {Rule} modifiers
 * @returns {Rule}
 */
function classVar($, modifiers) {
  return prec.left(
    PREC.ASSIGN,
    seq(
      modifiers,
      choice("var", "final"),
      optional($.optional),
      field(
        "name",
        choice(
          $.identifier,
          $.reification,
          alias($._name_conditional, $.conditional),
        ),
      ),
      optional($.property_accessor),
      // The compiler wants no `;` after an initializer that ends in `}` or
      // `#end` (a block, a function, inline markup, a conditional). "Ends
      // in" is not a rule of this grammar, so the `;` is optional after any
      // initializer rather than listing the forms and missing some. A type
      // is not given that latitude, only a structure: `var p : { x : Int }`.
      choice(
        seq(
          optional($._type_annotation),
          choice(seq("=", $._Expr, optional($._semicolon)), $._semicolon),
        ),
        seq(":", field("type", alias($._structure_type, $.ComplexType))),
      ),
    ),
  );
}

/**
 * @param {GrammarSymbols<string>} $
 * @param {Rule} modifiers
 * @returns {Rule}
 */
function classMethod($, modifiers) {
  return prec.right(
    PREC.ASSIGN,
    seq(modifiers, $._function_decl, optional($._semicolon)),
  );
}

export default grammar({
  name: "haxe",
  extras: ($) => [
    /\s+/,
    $.comment,
    $.conditional,
    // The directives of a conditional that cuts a construct, see the scanner.
    $.conditional_if,
    $.conditional_inactive,
    $._cut_conditional_end,
    $._end_mark,
  ],
  externals: ($) => [
    $._trailing_dot_float,
    $.markup,
    $._error_sentinel,
    // The scanner reads every `#if`, to tell a conditional whose branches are
    // whole nodes from one that cuts a construct.
    "#if",
    $._cut_if,
    $._cut_condition,
    $.conditional_inactive,
    $._cut_end,
    // Empty, before the `#end` of a whole-node conditional: how the scanner
    // records that the conditional is closed. `#end` itself stays a token of
    // the grammar: as an external one it costs a quarter more parse states.
    $._end_mark,
    // Never produced: valid inside a string, where `#if` is text.
    $._string_content,
  ],
  reserved: {
    global: (_) => RESERVED_KEYWORDS,
  },
  conflicts: ($) => [
    // `extern` is legal both as a TYPE modifier (`extern class Foo`) and as a
    // FIELD modifier (`extern private static inline var W:Int = 1024;`), so a
    // leading modifier run is ambiguous between opening a type declaration and
    // opening one of its members until the next keyword settles it.
    [
      $.AbstractType,
      $.ClassMethod,
      $.ClassType,
      $.ClassVar,
      $.DefType,
      $.EnumType,
    ],
    [
      $.AbstractType,
      $.ClassMethod,
      $.ClassType,
      $.ClassVar,
      $.DefType,
      $.EnumType,
      $._conditional_body,
    ],
    // A declarator in a var statement is ambiguous with itself: at `=` the
    // parser can take the initializer, or stop and let the enclosing EVars be
    // reduced so that `=` becomes an EBinop assignment. GLR has to carry both
    // or the third and later declarator in `var a = 1, b = 2, c = 3;` is lost.
    [$._var_declarator],
    // At `#if` after the body of a `try` or after a catch: the conditional
    // holds more catches of this `try`, or the `try` is over.
    [$.ETry],
    [$._catches],
    [$._catch_conditionals],
    [$.AbstractType, $.ClassType, $.ClassVar, $.ClassMethod],
    [
      $.AbstractType,
      $.ClassType,
      $.ClassVar,
      $.ClassMethod,
      $._conditional_body,
    ],
    [$.AbstractType, $._conditional_body],
    [$.AbstractType, $.DefType, $.EnumType, $._conditional_body],
    [$.AbstractType, $.DefType, $.EnumType],
    [$.EnumType, $._conditional_body],
    [$.ClassMethod, $._conditional_body],
    [$.ClassType, $.ClassMethod, $._conditional_body],
    [$.ClassType, $.ClassMethod],
    [$.ClassType, $.ClassVar, $.ClassMethod, $._conditional_body],
    [$.ClassType, $.ClassVar, $.ClassMethod],
    [$.ClassType, $._conditional_body],
    [$.ClassVar, $.ClassMethod, $._conditional_body],
    [$.ClassVar, $.ClassMethod],
    [$.ClassVar, $._conditional_body],
    [$.DefType, $.EnumType, $._conditional_body],
    [$.EBinop],
    [$.EBlock, $.EObjectDecl],
    [$.ECall, $.EFunction, $.ClassMethod],
    [$.ECall, $.EFunction, $.ClassMethod, $._conditional_body],
    [$.ECall],
    [$.EFunction],
    [$.TypePath],
    [$._compile_condition_atom, $._compile_condition_top],
    [$._EConst, $.FunctionArg],
    [$._expr_meta, $.FunctionArg],
    [$._expr_meta, $._expr_lhs],
    [$._EConst, $._expr_lhs],
    [$._Expr, $._expr_lhs],
    // `(Int)` is a parenthesised type or the argument list of a Haxe 4
    // function type; only a following `->` tells them apart.
    [$._function_type_arg, $._base_type],
    [$._block_or_expr, $._comprehension_body],
    [$._block_or_expr],
    [$._base_type, $.optional],
    [$._base_type, $._structure_type],
    [$._EConst, $._object_field],
    [$._class_field, $._conditional_body],
    [$._dot_path],
    [$._type_decl, $._class_field, $._conditional_body],
    [$._type_decl, $._conditional_body],
    [$.cases],
    [$.import, $._dot_path],
    [$._expr_prim],
    [$._expr_prim, $.ECall],
    [$._expr_prim, $.EObjectDecl],
    [$._expr_prim, $.EArrayDecl],
    [$.switch_case],
    [$._EConst, $.ClassVar, $.ClassMethod],
    [$._EConst, $.ClassType, $.ClassVar, $.ClassMethod],
    [$.AbstractType, $.ClassType, $._module_modifier],
    [$.ClassType, $._module_modifier],
    [$.AbstractType, $.ClassType, $._module_modifier, $.DefType, $.EnumType],
    [$._module_var, $._module_method],
    [$.ECall, $.EFunction, $._module_method],
    [$._var_declarator, $._module_property],
    [$.EThrow, $._conditional_body],
  ],
  inline: ($) => [
    $._semicolon,
    $.visibility,
    $.rest,
    $._expr_postfix,
    $._arg_name,
  ],
  word: ($) => $.identifier,
  rules: {
    module: ($) =>
      seq(
        optional($.package),
        // Imports are not held to the top: a leading `#if ... #end` parses as an
        // expression statement, and imports may still follow it.
        repeat(
          choice(
            $.import,
            $.using,
            $._type_decl,
            $._expr_statement,
            $._module_field,
            $.conditional_error,
          ),
        ),
      ),

    //////////////////////////////////////////////////////////////////////////

    package: ($) =>
      seq("package", optional(field("path", $._dot_path)), $._semicolon),

    import: ($) =>
      seq(
        "import",
        choice(
          seq(
            optional(field("path", seq($._dot_path, "."))),
            field("module", $.type_name),
            optional(field("sub", repeat1(seq(".", $.identifier)))),
            optional(
              choice(
                seq(".", $.wildcard),
                // `in` is the older spelling of `as`.
                seq(
                  choice("as", "in"),
                  field("alias", choice($.type_name, $.identifier)),
                ),
              ),
            ),
          ),
          seq(
            field(
              "path",
              seq(
                dotSep1($.package_name),
                choice("as", "in"),
                field("alias", choice($.type_name, $.identifier)),
              ),
            ),
          ),
          seq(field("path", repeat1(seq($.package_name, "."))), $.wildcard),
        ),
        $._semicolon,
      ),

    using: ($) =>
      seq(
        "using",
        optional(field("path", seq($._dot_path, "."))),
        repeat(seq($.type_name, ".")),
        field("type", $.type_name),
        $._semicolon,
      ),

    ///////////////////////////////////////////////////////////////////////////

    _expr_statement: ($) => seq($._Expr, optional($._semicolon)),

    _Expr: ($) =>
      choice($.EBinop, $.ETernary, $.EUnop, $._expr_postfix, $._headed_expr),
    // An expression whose left end is under `#if`:
    // `#if a x == null && #end y`, `#if a c ? x : #end y`.
    _headed_expr: ($) =>
      prec.right(
        PREC.ASSIGN,
        seq(alias($._head_conditional, $.conditional), $._Expr),
      ),
    _head_conditional: ($) =>
      seq(
        "#if",
        $._compile_condition_head,
        $._expr_head,
        repeat(
          alias(
            seq("#elseif", $._compile_condition_head, $._expr_head),
            $.conditional_elseif,
          ),
        ),
        optional(alias(seq("#else", $._expr_head), $.conditional_else)),
        $.conditional_end,
      ),
    _expr_head: ($) =>
      choice(
        seq($._Expr, choice("||", "&&", "|", "^", "&", "+", "-", "*", "/")),
        seq($._Expr, "?", $._Expr, ":"),
      ),
    _expr_postfix: ($) => choice($.ECall, $.EField, $.EArray, $._expr_prim),
    _expr_prim: ($) =>
      choice(
        $._expr_atom,
        $.EBreak,
        $.EContinue,
        $.EFor,
        $.EIf,
        $.EReturn,
        $.ESwitch,
        $.EThrow,
        $.ETry,
        $.EVars,
        $.EWhile,
        $._expr_meta,
        $.EBlock,
        // `#if` where an expression is required: `var b = #if f a #else 0 #end;`.
        // Elsewhere the conditional still floats as an extra. A rule cannot be
        // both an extra and a regular symbol, hence the aliased twin.
        alias($._expr_conditional, $.conditional),
      ),
    _expr_atom: ($) =>
      choice(
        $._EConst,
        $._EParenthesis,
        $.EObjectDecl,
        $.EArrayDecl,
        $.ENew,
        // `<div>…</div>`, see src/scanner.c
        $.markup,
      ),
    _expr_meta: ($) =>
      choice(
        $.EArrowFunction,
        $.ECast,
        $.ECheckType,
        $.EFunction,
        $.EMeta,
        $.EUntyped,
        //
        $.macro,
        $.reification,
        $.type_trace,
        $.wildcard_pattern,
      ),
    _expr_lhs: ($) => choice($.identifier, $.reification, $.EField, $.EArray),

    _block_or_expr: ($) =>
      choice(
        prec(1, $.EBlock),
        prec.dynamic(-1, seq($._Expr, optional($._semicolon))),
      ),

    ECall: ($) =>
      prec.left(
        PREC.CALL,
        seq(
          optional("inline"),
          field(
            "callee",
            choice(
              $._EParenthesis,
              // A call or index result is callable too: `makeHandler()()`,
              // `callbacks[i]()`.
              $.ECall,
              $.EArray,
              $.EField,
              $.identifier,
              alias("abstract", $.identifier),
              // A function named `$`, as jQuery externs have it.
              alias("$", $.identifier),
              // `#if a f #else g #end(x)`
              alias($._expr_conditional, $.conditional),
              $.super,
              $.this,
              $.null,
              $.ENew,
              $.ECheckType,
              // `untyped $bget(b, pos)`, a target builtin
              $.reification,
            ),
          ),
          "(",
          field("args", condList($, $._Expr)),
          ")",
        ),
      ),
    EField: ($) =>
      prec.left(
        PREC.CALL,
        seq(
          field("object", $._Expr),
          field("op", choice(".", "?.")),
          // As in Haxe, these keywords are field names after a dot,
          // `haxe.macro.Context`.
          field(
            "name",
            choice(
              $.identifier,
              $._reified_ident,
              alias(choice("macro", "extern", "function", "new"), $.identifier),
            ),
          ),
        ),
      ),
    EArray: ($) =>
      prec.left(
        PREC.CALL,
        seq(field("array", $._Expr), "[", field("index", $._Expr), "]"),
      ),
    _EConst: ($) =>
      choice(
        $.Int,
        $.Float,
        $.String,
        $.Regexp,
        $.true,
        $.false,
        $.null,
        $.this,
        $.super,
        $.identifier,
        // The value an abstract wraps, inside its own methods. Below the
        // modifier, which is what `abstract` before a declaration is.
        prec.dynamic(-1, prec(-1, alias("abstract", $.identifier))),
      ),
    _EParenthesis: ($) => prec(PREC.PRIMARY, seq("(", $._Expr, ")")),
    ENew: ($) =>
      choice(
        prec.left(PREC.CALL, seq("new", $._new_call)),
        // `inline new Point()` inlines the constructor; preferred over
        // reading `inline` as applying to a call on the new object.
        prec.left(PREC.CALL + 1, seq("inline", "new", $._new_call)),
      ),
    _new_call: ($) =>
      seq(
        $._reified_type_path,
        "(",
        commaSep($._Expr),
        ")",
      ),
    EFunction: ($) =>
      prec.right(PREC.CONTROL - 1, seq(optional("inline"), $._function_decl)),
    EArrowFunction: ($) =>
      prec.right(
        PREC.CONTROL - 1,
        seq(
          choice(
            seq("(", ")"),
            field("args", choice($._arg_name, $.reification)),
            seq(field("args", $._function_args), optional($._type_annotation)),
          ),
          "->",
          field("body", $._block_or_expr),
        ),
      ),
    EVars: ($) =>
      prec.right(
        PREC.ASSIGN,
        seq(
          choice("var", "final"),
          commaSep1($._var_declarator),
        ),
      ),
    _var_declarator: ($) =>
      seq(
        optional($._metadata),
        // `var $name = …` in a macro.
        field("name", choice($.identifier, $.reification)),
        optional(field("type", $._type_annotation)),
        optional(seq("=", field("value", $._Expr))),
      ),
    ETernary: ($) =>
      prec.right(
        PREC.TERNARY,
        seq(
          field("cond", $._Expr),
          "?",
          field("if", $._Expr),
          ":",
          field("else", $._Expr),
        ),
      ),
    EBinop: ($) => {
      const BINOPS = [
        {
          ops: [
            "=>",
            "=",
            "??=",
            "+=",
            "-=",
            "*=",
            "/=",
            "%=",
            "&=",
            "|=",
            "^=",
            "<<=",
            ">>=",
            ">>>=",
            "&&=",
            "||=",
          ],
          prec: PREC.ASSIGN,
          assoc: "right",
        },
        { ops: ["??"], prec: PREC.NULL_COALESCE, assoc: "right" },
        { ops: ["||"], prec: PREC.LOGICAL_OR, assoc: "left" },
        { ops: ["&&"], prec: PREC.LOGICAL_AND, assoc: "left" },
        { ops: ["|"], prec: PREC.BIT_OR, assoc: "left" },
        { ops: ["^"], prec: PREC.BIT_XOR, assoc: "left" },
        { ops: ["&"], prec: PREC.BIT_AND, assoc: "left" },
        { ops: ["==", "!="], prec: PREC.EQUALITY, assoc: "non" },
        { ops: [">", ">=", "<", "<="], prec: PREC.COMPARE, assoc: "non" },
        { ops: ["is"], prec: PREC.IS, rhs: $._reified_type_path, assoc: "non" },
        { ops: ["in"], prec: PREC.IN, assoc: "non" },
        { ops: ["<<", ">>", ">>>"], prec: PREC.SHIFT, assoc: "left" },
        { ops: ["+", "-"], prec: PREC.ADD, assoc: "left" },
        { ops: ["*", "/", "%"], prec: PREC.MULTIPLY, assoc: "left" },
        { ops: ["..."], prec: PREC.RANGE, assoc: "non" },
      ];
      return choice(
        ...BINOPS.map(({ ops, prec: level, assoc, rhs }) => {
          const op = ops.length === 1 ? ops[0] : choice(...ops);
          const rule = seq(
            field("left", $._Expr),
            field("op", op),
            field("right", rhs || $._Expr),
          );
          if (assoc === "right") return prec.right(level, rule);
          if (assoc === "left") return prec.left(level, rule);
          return prec(level, rule);
        }),
      );
    },
    EUnop: ($) =>
      choice(
        prec.right(
          PREC.UNARY,
          seq(
            // `...` is the spread, `f(...args)`.
            field("op", choice("++", "--", "+", "-", "!", "~", "...")),
            field("operand", $._Expr),
          ),
        ),
        $._postfix_unop,
      ),
    // `!` is a postfix operator to the parser too: `@:op(A!)`.
    _postfix_unop: ($) =>
      prec.left(
        PREC.POSTFIX,
        seq(
          field("operand", choice($._expr_lhs, $.this, $._EParenthesis)),
          field("op", choice("++", "--", "!")),
        ),
      ),
    EBlock: ($) =>
      prec.dynamic(
        -1,
        seq(
          "{",
          repeat(
            choice($._expr_statement, alias($._local_static_vars, $.EVars)),
          ),
          "}",
        ),
      ),
    // `static var` local to a function. Only as a statement of a block or of
    // a conditional standing where an expression may: anywhere else `static`
    // would also be the modifier of a class field under `#if`. The precedence
    // beats the inline lone-modifier alternative in `_conditional_body`, and a
    // `,` or `;` after a declarator belongs to the statement.
    _local_static_vars: ($) =>
      prec.right(
        31,
        seq(
          "static",
          choice("var", "final"),
          commaSep1($._var_declarator),
          optional($._semicolon),
        ),
      ),
    EObjectDecl: ($) =>
      prec.dynamic(
        -1,
        seq(
          "{",
          // A trailing comma after the last field is legal Haxe, and is what
          // multi-line configuration objects are usually written with.
          condList($, $._object_field),
          "}",
        ),
      ),
    _object_field: ($) =>
      seq(
        field("name", choice($.identifier, $.String)),
        ":",
        field("value", $._Expr),
      ),
    EArrayDecl: ($) =>
      prec(
        1,
        seq(
          "[",
          optional(
            choice(
              // Haxe permits a trailing comma after the last element,
              // `["a", "b",]`, which hand-maintained tables rely on so that
              // every line can end the same way.
              condList($, $._Expr),
              alias($._comprehension_for, $.EFor),
              $.EWhile,
            ),
          ),
          "]",
        ),
      ),
    _comprehension_for: ($) =>
      seq(
        optional("inline"),
        "for",
        "(",
        choice(
          seq(field("key", $.identifier), "=>", field("value", $.identifier)),
          field("var", $.identifier),
        ),
        "in",
        field("iterable", $._Expr),
        ")",
        field("body", $._comprehension_body),
      ),
    _comprehension_if: ($) =>
      seq(
        "if",
        "(",
        field("cond", $._Expr),
        ")",
        field("if", $._comprehension_body),
      ),
    _comprehension_body: ($) =>
      choice(
        alias($._comprehension_for, $.EFor),
        alias($._comprehension_if, $.EIf),
        $._Expr,
      ),
    EReturn: ($) => prec.right(PREC.CONTROL, seq("return", optional($._Expr))),
    EBreak: (_) => prec.right(PREC.CONTROL, "break"),
    EContinue: (_) => prec.right(PREC.CONTROL, "continue"),
    EThrow: ($) =>
      prec.right(PREC.CONTROL, seq("throw", field("expr", $._Expr))),
    ECast: ($) =>
      prec.right(
        PREC.CALL + 1,
        seq(
          "cast",
          choice(
            field("expr", $._Expr),
            seq(
              "(",
              field("expr", $._Expr),
              ",",
              field("type", $.ComplexType),
              ")",
            ),
          ),
        ),
      ),
    EUntyped: ($) => prec.right(seq("untyped", $._Expr)),
    EFor: ($) => {
      const loop = seq(
        "for",
        "(",
        choice(
          seq(
            choice(
              seq(
                field("key", $.identifier),
                "=>",
                field("value", $.identifier),
              ),
              field("var", $.identifier),
            ),
            "in",
            field("iterable", $._Expr),
          ),
          // The parser takes any expression and leaves `x in y` to the typer:
          // `macro for (1) "foo"`.
          prec.dynamic(-1, field("iterable", $._Expr)),
        ),
        ")",
        field("body", $._block_or_expr),
      );
      return choice(
        prec(PREC.PRIMARY + 1, loop),
        // Above the plain form, or `inline` would start a call of the result.
        prec(PREC.PRIMARY + 2, seq("inline", loop)),
      );
    },
    EIf: ($) =>
      prec.right(
        PREC.CONTROL + 1,
        seq(
          "if",
          "(",
          field("cond", $._Expr),
          ")",
          field("if", $._block_or_expr),
          optional(seq("else", field("else", $._block_or_expr))),
        ),
      ),
    EWhile: ($) =>
      prec.right(
        PREC.CONTROL + 1,
        choice(
          seq(
            "while",
            "(",
            field("cond", $._Expr),
            ")",
            field("body", $._block_or_expr),
          ),
          seq(
            "do",
            field("body", $._block_or_expr),
            "while",
            "(",
            field("cond", $._Expr),
            ")",
          ),
        ),
      ),
    ESwitch: ($) =>
      prec(
        PREC.CONTROL,
        seq(
          "switch",
          field("subject", $._Expr),
          "{",
          optional(field("cases", $.cases)),
          optional(field("default", $.switch_default)),
          "}",
        ),
      ),
    cases: ($) => repeat1($.switch_case),
    // `case var x:` binds `x` as a capture. Precedence above a type annotation
    // so the trailing `:` is the case colon, not the start of `var x : T`.
    _capture_variable: ($) =>
      prec(
        PREC.TYPE_ANNOTATION + 1,
        seq("var", field("name", choice($.identifier, $.reification))),
      ),
    switch_case: ($) =>
      prec.dynamic(
        -1,
        seq(
          "case",
          field(
            "patterns",
            commaSep1(choice($._Expr, alias($._capture_variable, $.EVars))),
          ),
          // The guard is any expression; `if (x > 0)` is just a
          // parenthesised one.
          optional(seq("if", field("guard", $._Expr))),
          ":",
          field("body", repeat($._case_statement)),
        ),
      ),
    _case_statement: ($) =>
      choice($._expr_statement, alias($._local_static_vars, $.EVars)),
    switch_default: ($) =>
      prec.right(
        1,
        seq(
          choice("default", seq("case", alias($.wildcard_pattern, ""))),
          ":",
          field("body", repeat($._case_statement)),
        ),
      ),
    // The compiler takes `try` with no `catch` at all.
    ETry: ($) => tryTail($, seq("try", $._block_or_expr)),
    _catches: ($) => tryTail($, $._catch),
    _catch_conditionals: ($) =>
      tryTail($, alias($._catch_conditional, $.conditional)),
    // A conditional after a `try` or a catch belongs to that `try` when its
    // first branch starts with a catch, when a later branch is made of
    // catches, or when a catch comes after it; any other one follows the
    // finished `try`.
    _catch_conditional: ($) => {
      const rest = [
        repeat(
          choice(
            $.conditional_elseif,
            alias($._catch_conditional_elseif, $.conditional_elseif),
          ),
        ),
        optional(
          choice(
            $.conditional_else,
            alias($._catch_conditional_else, $.conditional_else),
          ),
        ),
        $.conditional_end,
      ];
      const head = ["#if", $._compile_condition_head];
      return choice(
        prec.dynamic(1, seq(...head, repeat1($._catch), ...rest)),
        prec.dynamic(-1, seq(...head, ...rest)),
      );
    },
    // The static precedence takes a catch for this rule rather than for the
    // general branch; a branch with anything else leaves the other parse.
    _catch_conditional_elseif: ($) =>
      prec.dynamic(
        2,
        seq("#elseif", $._compile_condition_head, repeat1(prec(1, $._catch))),
      ),
    _catch_conditional_else: ($) =>
      prec.dynamic(2, seq("#else", repeat1(prec(1, $._catch)))),
    _catch: ($) =>
      seq(
        "catch",
        "(",
        field("name", choice($.identifier, $.reification)),
        optional($._type_annotation),
        ")",
        field("body", $._block_or_expr),
      ),
    ECheckType: ($) =>
      prec.right(
        PREC.TYPE_ANNOTATION,
        seq("(", field("expr", $._Expr), $._type_annotation, ")"),
      ),
    EMeta: ($) =>
      prec.right(
        PREC.PRIMARY,
        seq($._metadata, field("expr", $._Expr)),
        // seq(
        //   repeat1($.MetaDataEntry),
        //   field("expr", choice($._type_decl, $.EFunction, $.EVars)),
        // ),
      ),

    macro: ($) =>
      prec(
        PREC.MACRO,
        seq(
          "macro",
          choice(
            $._Expr,
            // A type, `macro :Array<$t>`.
            seq(":", $.ComplexType),
            // A class whose fields are spliced elsewhere; the name is optional.
            alias($._macro_class, $.ClassType),
            $.EnumType,
          ),
        ),
      ),
    _macro_class: ($) =>
      seq(
        field("kind", "class"),
        optional($._type_decl_signature),
        repeat(
          choice(
            seq("extends", field("extends", $._reified_type_path)),
            seq("implements", field("implements", $._reified_type_path)),
          ),
        ),
        "{",
        repeat($._class_field),
        "}",
      ),
    reification: ($) =>
      prec(
        PREC.UNARY,
        choice(
          // Single token so `$typeof` / `$typePath` out-munch `"$type"`.
          $._reified_ident_token,
          seq("$", token.immediate("{"), $._Expr, "}"),
          seq(token(/\$e\s*\{/), $._Expr, "}"),
          seq(token(/\$a\s*\{/), commaSep($._Expr), "}"),
          seq(
            token(/\$b\s*\{/),
            repeat(seq($._Expr, optional($._semicolon))),
            "}",
          ),
          seq(token(/\$i\s*\{/), $._Expr, "}"),
          seq(token(/\$p\s*\{/), commaSep($._Expr), "}"),
          seq(token(/\$v\s*\{/), $._Expr, "}"),
        ),
      ),
    _reified_ident_token: (_) => token(/\$[a-zA-Z_][a-zA-Z0-9_]*/),
    // Identifier-only reification for type and declaration-name positions where
    // `{` may immediately follow (e.g. `class $e { ... }`), so `$e {` is not
    // lexed as `$e{...}`.
    _reified_ident: ($) => alias($._reified_ident_token, $.reification),

    type_trace: ($) =>
      prec(
        PREC.CALL + 1,
        seq("$type", "(", field("type", $._Expr), repeat(seq(",", $._Expr)), ")"),
      ),

    // ------------------------------------------------------------------------

    TypePath: ($) => {
      const sub = field(
        "sub",
        prec.left(PREC.PRIMARY, seq(".", choice($.identifier, $._reified_ident))),
      );
      const params = optional(field("params", $._type_arguments));
      return choice(
        seq(
          repeat(seq(field("pack", $.package_name), ".")),
          field("name", $.type_name),
          optional(sub),
          params,
        ),
        seq(
          repeat1(seq(field("pack", $.package_name), ".")),
          field("name", $._reified_ident),
          optional(sub),
          params,
        ),
        seq(field("name", $._reified_ident), sub, params),
      );
    },
    _reified_type_path: ($) =>
      choice(
        $.TypePath,
        prec.right(
          seq($._reified_ident, optional(field("params", $._type_arguments))),
        ),
      ),

    ComplexType: ($) =>
      choice(
        $._base_type,
        prec.left(
          2,
          field("TIntersection", seq($.ComplexType, "&", $.ComplexType)),
        ),
        prec.right(
          1,
          field(
            "TFunction",
            seq(field("arg", $._base_type), "->", field("ret", $.ComplexType)),
          ),
        ),
        // Haxe 4 function types: `() -> Void`, `(Int, String) -> Void`,
        // `(a:Int, ?b:String) -> Void`. A single unnamed argument, `(Int) ->
        // Void`, also matches the old form with a parenthesised argument; the
        // dynamic precedence picks this reading.
        prec.dynamic(
          1,
          seq(
            "(",
            commaSep(field("arg", $._function_type_arg)),
            optional(","),
            ")",
            "->",
            field("ret", $.ComplexType),
          ),
        ),
      ),

    _function_type_arg: ($) => choice($.ComplexType, $.FunctionTypeArg),

    FunctionTypeArg: ($) =>
      seq(
        optional($.optional),
        optional("..."),
        // After `(` in a type the lexer cannot yet tell an argument name from
        // a type, and prefers `type_name`/`package_name`; accept all three.
        field(
          "name",
          choice(
            $.identifier,
            alias($.package_name, $.identifier),
            alias($.type_name, $.identifier),
            $._reified_ident,
          ),
        ),
        ":",
        field("type", $.ComplexType),
      ),

    _base_type: ($) =>
      choice(
        //field("TPath", prec(PREC.PRIMARY, $.TypePath)),
        prec(PREC.PRIMARY, $.TypePath),
        $.TAnonymous,
        seq("(", choice($.ComplexType, $.FunctionTypeArg), ")"),
        // In macros, `macro :Null<$t>` and `macro :$tp<Int>`.
        prec.right(
          seq($._reified_ident, optional(field("params", $._type_arguments))),
        ),
        // The conditional may choose the type the parameters are applied to:
        // `Map<Int, #if hl hl.NativeArray #else Array #end<T>>`.
        prec.right(
          seq(
            alias($._type_conditional, $.conditional),
            optional(field("params", $._type_arguments)),
          ),
        ),
        prec.right(seq("?", $._base_type)), // TOptional: ?Int
        prec.right(seq("...", $._base_type)), // TRest: ...Int -> haxe.Rest<Int>
      ),

    TAnonymous: ($) =>
      prec.right(
        PREC.OBJECT_DECL,
        seq(
          "{",
          optional(repeat1(seq(">", field("extends", $._reified_type_path), ","))),
          // commaSep accepts zero Fields (the empty `{}` structure) and the
          // comma short form `{a:T, b:U}`. The trailing semicolon that closes a
          // typedef/var declaration is consumed by the enclosing rule, not here,
          // so an anonymous-structure var type does not swallow the field's `;`.
          choice(seq(commaSep($.Field), optional(",")), repeat($._class_field)),
          "}",
        ),
      ),
    _structure_type: ($) => $.TAnonymous,
    _optional_field: ($) =>
      seq(
        $.optional,
        field("name", choice($.identifier, $._reified_ident)),
        ":",
        field("type", $.ComplexType),
      ),
    Field: ($) =>
      seq(
        optional($.optional),
        field("name", choice($.identifier, $._reified_ident)),
        ":",
        field("type", $.ComplexType),
      ),

    TypeParameter: ($) =>
      seq(
        optional($._metadata),
        field("name", choice($.type_name, $._reified_ident)),
        optional(seq(":", field("constraint", $.ComplexType))),
        optional(seq("=", field("default", $.ComplexType))),
      ),

    // One rule wherever a run of metadata may open more than one construct
    // (`@:a @:b final class C {}` against `@:a @:b final x = 1`), so that the
    // parser need not tell them apart before the construct itself does.
    _metadata: ($) => prec.right(repeat1($.MetaDataEntry)),
    MetaDataEntry: ($) =>
      prec.right(
        seq(
          "@",
          optional(token.immediate(":")),
          // Names may be dotted, `@:flash.property`, and may be keywords,
          // `@:extern`, so they're lexed as one token rather than identifiers.
          field(
            "name",
            alias(
              token.immediate(/[a-zA-Z_][a-zA-Z0-9_]*(\.[a-zA-Z_][a-zA-Z0-9_]*)*/),
              $.identifier,
            ),
          ),
          // As in Haxe, arguments must follow the name directly;
          // `@:privateAccess (cast x : T).f` is metadata on an expression.
          optional(
            seq(token.immediate("("), field("params", commaSep($._Expr)), ")"),
          ),
        ),
      ),

    // `_` is lexed as a wildcard but is an ordinary argument name, `(_, _) -> 0`.
    _arg_name: ($) =>
      choice($.identifier, alias($.wildcard_pattern, $.identifier)),
    FunctionArg: ($) =>
      //ISSUE: without dynamic ECast fails
      prec.dynamic(
        1,
        seq(
          optional($._metadata),
          optional($.optional),
          optional(field("rest", $.rest)),
          field("name", choice($._arg_name, $.reification)),
          optional(field("type", $._type_annotation)),
          optional(seq("=", field("value", $._Expr))),
        ),
      ),

    // ------------------------------------------------------------------------

    _type_decl: ($) =>
      seq(
        optional(field("meta", $._metadata)),
        choice($.AbstractType, $.ClassType, $.DefType, $.EnumType),
      ),

    AbstractType: ($) =>
      seq(
        // `extern` and `private` (via $.visibility) are the only non-enum
        // abstract rights the compiler's decl_flag_to_abstract_flag accepts
        // (src/syntax/parser.ml); `final` is rejected, so it is omitted here.
        optional(repeat1(choice($.visibility, "enum", "extern"))),
        "abstract",
        $._type_decl_signature,
        // `@:coreType abstract Int64 {}` has no underlying type
        optional(seq("(", field("type", $.ComplexType), ")")),
        repeat(
          choice(
            field("from", seq("from", $.ComplexType)),
            field("to", seq("to", $.ComplexType)),
          ),
        ),
        "{",
        repeat($._class_field),
        "}",
      ),

    ClassType: ($) =>
      seq(
        optional(repeat1(choice($.visibility, "abstract", "extern", "final"))),
        field("kind", choice("class", "interface")),
        $._type_decl_signature,
        repeat(
          choice(
            seq("extends", field("extends", $._reified_type_path)),
            seq("implements", field("implements", $._reified_type_path)),
          ),
        ),
        "{",
        repeat($._class_field),
        "}",
      ),
    _class_field: ($) =>
      seq(optional($._metadata), choice($.ClassVar, $.ClassMethod)),
    ClassVar: ($) => classVar($, optional(repeat1(varModifier($)))),
    // The name chosen by a conditional: `var #if a x #else y #end : T;`.
    _name_conditional: ($) =>
      seq(
        "#if",
        $._compile_condition_head,
        choice($.identifier, $.reification),
        repeat(alias($._name_conditional_elseif, $.conditional_elseif)),
        optional(alias($._name_conditional_else, $.conditional_else)),
        $.conditional_end,
      ),
    _name_conditional_elseif: ($) =>
      seq(
        "#elseif",
        $._compile_condition_head,
        choice($.identifier, $.reification),
      ),
    _name_conditional_else: ($) =>
      seq("#else", choice($.identifier, $.reification)),
    property_accessor: ($) =>
      seq(
        "(",
        field("get", $.property_access),
        ",",
        field("set", $.property_access),
        ")",
      ),
    property_access: ($) =>
      seq(optional("private"), $._property_access),
    _property_access: ($) =>
      choice(
        alias("default", $.default),
        alias("get", $.get),
        alias("set", $.set),
        alias("dynamic", $.dynamic),
        alias("never", $.never),
        $.null,
        $.identifier,
      ),
    ClassMethod: ($) =>
      classMethod($, optional(repeat1(methodModifier($)))),
    // A field of the module itself. It needs a modifier in front: without
    // one, `var x = 1;` and `function f() {}` are the expression statements
    // they have always been.
    _module_field: ($) =>
      prec.dynamic(
        -1,
        seq(
          optional($._metadata),
          choice(
            alias($._module_var, $.ClassVar),
            alias($._module_property, $.ClassVar),
            alias($._module_method, $.ClassMethod),
          ),
        ),
      ),
    // `inline` stays a bare token: it also opens an expression, and the two
    // readings must not part before the token after it is seen.
    _module_modifier: ($) =>
      choice($.visibility, "dynamic", "extern", "overload"),
    _module_var: ($) =>
      classVar(
        $,
        seq(choice($._module_modifier, "inline"), repeat(varModifier($))),
      ),
    // A property is a field with or without a modifier: `var x(get, set):T;`.
    _module_property: ($) =>
      seq(
        choice("var", "final"),
        field("name", choice($.identifier, $.reification)),
        $.property_accessor,
        optional($._type_annotation),
        choice(seq("=", $._Expr, optional($._semicolon)), $._semicolon),
      ),
    _module_method: ($) =>
      classMethod(
        $,
        seq(choice($._module_modifier, "inline"), repeat(methodModifier($))),
      ),
    DefType: ($) =>
      seq(
        optional(repeat1(choice($.visibility, "extern"))),
        "typedef",
        $._type_decl_signature,
        "=",
        field("type", $.ComplexType),
        optional($._semicolon),
      ),

    EnumType: ($) =>
      seq(
        optional(repeat1(choice($.visibility, "extern"))),
        "enum",
        $._type_decl_signature,
        "{",
        repeat($.EnumConstructor),
        "}",
      ),
    EnumConstructor: ($) =>
      seq(
        optional(field("meta", $._metadata)),
        field("name", $.identifier),
        optional(field("params", $._type_params)),
        optional(field("args", $._function_args)),
        optional(field("ret", $._type_annotation)),
        $._semicolon,
      ),

    _function_decl: ($) =>
      seq(
        "function",
        optional(
          field(
            "name",
            choice($.identifier, alias("new", $.identifier), $.reification),
          ),
        ),
        // Anonymous functions take type parameters too, `function<T>(x:T)`
        optional(field("params", $._type_params)),
        $._function_args,
        optional(field("ret", $._type_annotation)),
        choice(field("body", $._block_or_expr), $._semicolon),
      ),

    _type_decl_signature: ($) =>
      seq(
        field("name", choice($.type_name, $._reified_ident)),
        optional($._type_params),
      ),

    // ------------------------------------------------------------------------

    // Haxe 4.3 type suffixes: `3i64`, `0xFFu32`, `1.5f64`.
    Int: (_) =>
      choice(
        /0x[a-fA-F\d][a-fA-F\d_]*_?[iu]\d+/,
        /0x[a-fA-F\d][a-fA-F\d_]*/,
        /0b[01][01_]*_?[iu]\d+/,
        /0b[01][01_]*/,
        // No octal: the Haxe lexer (src/syntax/lexer.ml) accepts only decimal,
        // 0x and 0b integer forms; `0o...` is intentionally rejected.
        /\d[\d_]*_?[iu]\d+/,
        /\d[\d_]*/,
      ),

    Float: ($) =>
      choice(
        /\d[\d_]*\.\d[\d_]*([eE][+-]?\d[\d_]*)?_?f\d+/,
        /\d[\d_]*\.\d[\d_]*([eE][+-]?\d[\d_]*)?/,
        /\d[\d_]*\.[eE][+-]?\d[\d_]*_?f\d+/,
        /\d[\d_]*\.[eE][+-]?\d[\d_]*/,
        // The fraction must start with a digit: `m._11` is a field access.
        /\.\d[\d_]*([eE][+-]?\d[\d_]*)?_?f\d+/,
        /\.\d[\d_]*([eE][+-]?\d[\d_]*)?/,
        /\d[\d_]*[eE][+-]?\d[\d_]*_?f\d+/,
        /\d[\d_]*[eE][+-]?\d[\d_]*/,
        /\d[\d_]*_?f\d+/,
        // Trailing-dot float `N.` (e.g. `0.`, `1000.`), see src/scanner.c.
        $._trailing_dot_float,
      ),

    String: ($) =>
      choice(
        seq(
          "'",
          repeat(
            choice(
              alias(token.immediate(prec(1, /[^'\\$]+/)), $.fragment),
              $._string_content,
              // `$$` is the literal-dollar escape in interpolated strings; it
              // must out-munch the single-`$` interpolation start.
              alias(token.immediate(prec(2, "$$")), $.escape_sequence),
              $.escape_sequence,
              $.interpolation,
              // A `$` that starts no interpolation is literal, `'$'.code`.
              alias("$", $.fragment),
            ),
          ),
          "'",
        ),
        seq(
          '"',
          repeat(
            choice(
              alias(token.immediate(prec(1, /[^"\\]+/)), $.fragment),
              $._string_content,
              $.escape_sequence,
            ),
          ),
          '"',
        ),
      ),
    escape_sequence: () => token.immediate(seq("\\", /./)),
    interpolation: ($) =>
      seq(
        "$",
        choice(
          // Above `fragment`, which may also follow a lone `$`.
          seq(token.immediate(prec(2, "{")), $._Expr, "}"),
          alias(
            token.immediate(prec(2, /[a-zA-Z_][a-zA-Z0-9_]*/)),
            $.identifier,
          ),
        ),
      ),

    Regexp: (_) =>
      seq("~/", repeat(choice(/[^/\\\n]/, /\\./)), "/", /[gimsu]*/),

    true: (_) => "true",
    false: (_) => "false",
    null: (_) => "null",
    this: (_) => "this",
    super: (_) => "super",
    rest: (_) => "...",

    // ------------------------------------------------------------------------

    _dot_path: ($) => dotSep1($.package_name),

    _type_annotation: ($) =>
      prec(PREC.TYPE_ANNOTATION, seq(":", field("type", $.ComplexType))),

    _type_params: ($) => seq("<", commaSep1($.TypeParameter), ">"),
    _type_arguments: ($) => seq("<", commaSep($._type_argument), ">"),
    // A type argument is a type or, for const type parameters, a literal/const
    // expression (e.g. `Vector<3>`, `Foo<"x">`, `Foo<true>`, `Foo<[1,2]>`).
    _type_argument: ($) =>
      choice(
        $.ComplexType,
        $.Int,
        $.Float,
        $.String,
        $.true,
        $.false,
        $.null,
        $.Regexp,
        $.EArrayDecl,
        // The default of the type parameter: `Map<default, Int>`.
        alias("default", $.default),
        seq("-", choice($.Int, $.Float)),
        seq(choice("!", "~"), choice($.Int, $.Float, $.String)),
      ),

    _function_args: ($) =>
      seq(
        "(",
        optional(seq(field("args", commaSep1($.FunctionArg)), optional(","))),
        ")",
      ),

    // ------------------------------------------------------------------------

    visibility: (_) => choice("public", "private"),

    // Declared before `identifier` so it wins in `(h3d.Engine) -> Void`
    // without needing lexical `prec(1)`, which would otherwise outrank keyword
    // type arguments (`Map<default, Int>`, `Foo<null>`).
    // Like Haxe, case is decided by the first letter after any leading
    // underscores, so `__Int64` is a type and `_impl` a package.
    package_name: (_) => /_*[a-z][a-zA-Z0-9_]*/,
    identifier: (_) => /[a-zA-Z_][a-zA-Z0-9_]*/,
    type_name: (_) => token(prec(1, /_*[A-Z][a-zA-Z0-9_]*/)),

    optional: (_) => "?",
    wildcard: (_) => "*",
    wildcard_pattern: (_) => "_",
    _semicolon: (_) => ";",

    comment: ($) => choice($.line_comment, $.block_comment),
    line_comment: (_) => token(seq("//", /[^\n]*/)),
    block_comment: (_) => token(seq("/*", /[^*]*\*+([^/*][^*]*\*+)*\//)),

    // ------------------------------------------------------------------------

    conditional: ($) =>
      conditional(
        $,
        $._conditional_body,
        $.conditional_elseif,
        $.conditional_else,
      ),
    // Where an expression may stand no class field can, so `static var` in a
    // branch is the local variable of a function.
    _expr_conditional: ($) =>
      conditional(
        $,
        $._expr_conditional_body,
        alias($._expr_conditional_elseif, $.conditional_elseif),
        alias($._expr_conditional_else, $.conditional_else),
      ),
    _expr_conditional_body: ($) =>
      choice(alias($._local_static_vars, $.EVars), $._conditional_body),
    _expr_conditional_elseif: ($) =>
      seq(
        "#elseif",
        $._compile_condition_head,
        repeat($._expr_conditional_body),
      ),
    _expr_conditional_else: ($) =>
      seq("#else", repeat($._expr_conditional_body)),
    // Primary/unary compile-time condition allowed without outer parentheses
    // after `#if`/`#elseif` (matching Haxe's `parse_macro_cond`).
    _compile_condition_atom: ($) =>
      choice(
        $.identifier,
        // A keyword is a flag name here (parse_macro_cond): `#if static`,
        // `#if false`. Left out are the ones that start an expression, which
        // would also read as the argument of a call: `#if a (return x) #end`.
        alias(
          choice(
            ...RESERVED_KEYWORDS.filter((kw) => !EXPR_START_KEYWORDS.includes(kw)),
            "macro",
          ),
          $.identifier,
        ),
        // Below the expression reading: `if (a != null #if (x) && (b == null) #end)`.
        prec.dynamic(-1, alias(choice("true", "false", "null"), $.identifier)),
        $.Int,
        $.Float,
        $.String,
        $._compile_condition_paren,
        // `version("1.12.0")`. The `(` must follow the name directly, or
        // `#if js (a) #end` would read as a call.
        prec(
          8,
          seq(
            $.identifier,
            token.immediate("("),
            commaSep($.compile_condition),
            ")",
          ),
        ),
        prec.left(
          7,
          seq(
            alias($._compile_condition_atom, $.compile_condition),
            token.immediate("."),
            choice($.identifier, alias(choice(...RESERVED_KEYWORDS), $.identifier)),
          ),
        ),
        prec.right(
          6,
          seq("!", alias($._compile_condition_atom, $.compile_condition)),
        ),
      ),
    _compile_condition_paren: ($) => seq("(", $.compile_condition, ")"),
    // Top-level `#if`/`#elseif` condition: primary/unary condition (so
    // unparenthesised `#if !js || expr #end` parses `!js` as the condition
    // and `|| expr` as `conditional_binop`), plus comparisons and parenthesised
    // `&&` pairs kept for upstream corpus/example compatibility.
    _compile_condition_head: ($) =>
      alias($._compile_condition_top, $.compile_condition),
    _compile_condition_top: ($) =>
      choice(
        $._compile_condition_atom,
        prec.left(
          3,
          seq(
            alias($._compile_condition_atom, $.compile_condition),
            choice(">", ">=", "<", "<=", "==", "!="),
            alias($._compile_condition_atom, $.compile_condition),
          ),
        ),
        seq(
          alias($._compile_condition_paren, $.compile_condition),
          "&&",
          alias($._compile_condition_paren, $.compile_condition),
        ),
      ),
    // Full compile-time condition expression inside parentheses: `#if (a || b)`.
    compile_condition: ($) =>
      choice(
        $._compile_condition_atom,
        prec.left(
          5,
          seq($.compile_condition, choice("*", "/", "%"), $.compile_condition),
        ),
        prec.left(
          4,
          seq($.compile_condition, choice("+", "-"), $.compile_condition),
        ),
        prec.left(
          3,
          seq(
            $.compile_condition,
            choice(">", ">=", "<", "<=", "==", "!="),
            $.compile_condition,
          ),
        ),
        prec.left(2, seq($.compile_condition, "&&", $.compile_condition)),
        prec.left(1, seq($.compile_condition, "||", $.compile_condition)),
      ),
    // A branch is a run of whole nodes, plus the listed pieces of the node
    // around it. A branch the scanner sees to be no such run is a
    // `conditional_if`: one with an unpaired bracket (`#if a for (..) { #else
    // if (..) { #end`, a function header per branch), the head of an `if`
    // (`#if a if (x) #else if (y) #end z;`), a declaration keyword, with its
    // name or without (`#if a final #else var #end x:T;`), a `;` in place of
    // a function body, an `else if` before another `else`.
    // Deliberately not parsed, costing more than it would recover: the head
    // of another statement (`#if a while (x) #else while (y) #end z;`).
    _conditional_body: ($) =>
      choice(
        // ISSUE: adding everything sucks
        $.import,
        $.using,
        $._class_field,
        $._expr_statement,
        $._type_decl,
        $.visibility,
        // A modifier only some targets get, `#if !hl inline #end`. Least
        // preferred, so `#if x inline function f() {} #end` stays a method.
        prec.dynamic(
          -1,
          choice(
            "inline",
            "static",
            "extern",
            "override",
            "dynamic",
            "overload",
            "macro",
            "final",
            "enum",
          ),
        ),
        // An `if` whose body follows `#end`, `#if c if (x) #end { … }` and
        // `#if c if (x) a; else #end b;`.
        prec.dynamic(
          -1,
          seq(
            "if",
            "(",
            field("cond", $._Expr),
            ")",
            optional(seq(field("if", $._block_or_expr), "else")),
          ),
        ),
        // `class C #if !strict implements Dynamic #end {`
        seq("extends", field("extends", $._reified_type_path)),
        seq("implements", field("implements", $._reified_type_path)),
        $.conditional_error,
        $._metadata,
        // Pieces of an enclosing list (array, arguments, object or structure
        // fields): `[#if a "x", "y" #end]`, `{ #if a f: 1, #end }`. A structure
        // field is read as an object field, so its type must look like an
        // expression (`f: a.B`, not `f: Array<T>`).
        ",",
        $._object_field,
        // `?` marks a structure field for certain, so that one keeps its type.
        alias($._optional_field, $.Field),
        // Clauses of an enclosing `try` / `switch`.
        $._catch,
        $.switch_case,
        $.switch_default,
        // The end of the expression before it: `a == b #if x && c #end`,
        // `s #if sys .replace("\x00", "\\x00") #end`.
        $.conditional_binop,
        prec.right(
          seq(
            choice(".", "?."),
            field("name", $.identifier),
            optional(seq("(", field("args", condList($, $._Expr)), ")")),
          ),
        ),
        // The result type of the function before it: `f() #if x : T #end {`.
        $._type_annotation,
        // `else` across the boundary: `if (a) b; #if x else c; #end`.
        seq("else", field("else", $._block_or_expr)),
        // The keyword of the call after it: `#if x rethrow #else throw #end (e)`.
        "throw",
      ),
    conditional_binop: ($) =>
      seq(
        field(
          "op",
          choice(
            "??",
            "||",
            "&&",
            "|",
            "^",
            "&",
            "<<",
            ">>",
            ">>>",
            "*",
            "/",
            "%",
          ),
        ),
        field("right", $._Expr),
      ),
    // `#if` used as a type, `var b:#if js A #else B #end;`.
    _type_conditional: ($) =>
      seq(
        "#if",
        $._compile_condition_head,
        $.ComplexType,
        repeat(alias($._type_conditional_elseif, $.conditional_elseif)),
        optional(alias($._type_conditional_else, $.conditional_else)),
        $.conditional_end,
      ),
    _type_conditional_elseif: ($) =>
      seq("#elseif", $._compile_condition_head, $.ComplexType),
    _type_conditional_else: ($) => seq("#else", $.ComplexType),
    conditional_elseif: ($) =>
      seq(
        "#elseif",
        $._compile_condition_head,
        repeat($._conditional_body),
      ),
    conditional_else: ($) => seq("#else", repeat($._conditional_body)),
    conditional_error: ($) => seq("#error", $.String),
    conditional_end: (_) => "#end",
    // `#if a f( #else g( #end x)`: a branch with an unpaired bracket is no run
    // of whole nodes. The scanner gives the directives of such a conditional
    // as extras, so the first branch is parsed in place as plain code and the
    // other branches are one opaque `conditional_inactive`.
    conditional_if: ($) => seq($._cut_if, $._cut_condition),
    _cut_conditional_end: ($) => alias($._cut_end, $.conditional_end),
  },
});
