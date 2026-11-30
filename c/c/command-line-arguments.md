# Command Line Arguments in C

Command-line arguments allow values to be passed to a program when it starts.

The common form of `main()` is:

```c
int main(int argc, char *argv[])
```

## argc

`argc` contains the number of command-line arguments.

## argv

`argv` is an array of strings containing the arguments.

## Example

```c
#include <stdio.h>

int main(int argc, char *argv[]) {

    printf("Argument count: %d\n", argc);

    for (int i = 0; i < argc; i++) {
        printf("Argument %d: %s\n", i, argv[i]);
    }

    return 0;
}
```

If the program is run as:

```text
./program hello world
```

The arguments include:

```text
./program
hello
world
```

## Important Point

> `argv[0]` conventionally contains the program name, while additional arguments begin at `argv[1]`.

## Practice

1. Print all command-line arguments.
2. Write a program that reads a name from the command line.
3. Create a simple command-line calculator.