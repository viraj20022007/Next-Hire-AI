# Storage Classes in C

Storage-class specifiers affect properties such as scope, linkage, and storage duration.

Commonly encountered storage-class specifiers include:

- `auto`
- `static`
- `extern`
- `register`

## auto

Local variables have automatic storage duration by default.

```c
void test() {
    auto int x = 10;
}
```

The `auto` keyword is rarely needed because local variables are automatic by default.

## static Local Variable

A local `static` variable retains its value between function calls.

```c
#include <stdio.h>

void counter() {

    static int count = 0;

    count++;

    printf("%d\n", count);
}

int main() {

    counter();
    counter();
    counter();

    return 0;
}
```

Output:

```text
1
2
3
```

## extern

`extern` declares an object or function defined elsewhere.

Example:

```c
extern int total;
```

The actual definition must exist in an appropriate source file.

## register

`register` is a historical hint that a variable may benefit from being stored in a CPU register.

Modern compilers generally make their own optimization decisions.

## Important Point

> Storage class concepts are mainly about scope, linkage, and storage duration rather than simply where a variable is physically stored.

## Practice

1. Create a static counter.
2. Create two source files and experiment with `extern`.
3. Compare a normal local variable with a static local variable.