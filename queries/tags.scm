; Type declarations -----------------------------------------------------------

(ClassType
  name: [(type_name) (reification)] @name) @definition.class

(EnumType
  name: [(type_name) (reification)] @name) @definition.enum

(AbstractType
  name: [(type_name) (reification)] @name) @definition.class

(DefType
  name: [(type_name) (reification)] @name) @definition.type

; Methods and functions --------------------------------------------------------

(ClassMethod
  name: [(identifier) (reification)] @name) @definition.method

(EFunction
  name: [(identifier) (reification)] @name) @definition.function

; Fields -----------------------------------------------------------------------

(ClassVar
  name: [(identifier) (reification)] @name) @definition.field

(Field
  name: [(identifier) (reification)] @name) @definition.field

; Enum constructors ------------------------------------------------------------

(EnumConstructor
  name: (identifier) @name) @definition.enum
