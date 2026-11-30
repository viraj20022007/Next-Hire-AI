# enum and typedef in C

## enum

An enumeration defines a set of named integer constants.

```c
enum Day {
    MONDAY,
    TUESDAY,
    WEDNESDAY,
    THURSDAY,
    FRIDAY
};
```

By default, the first enumerator has value `0`, and subsequent enumerators increase by one unless explicitly assigned.

## Example

```c
enum Status {
    SUCCESS = 1,
    FAILURE = 0
};

enum Status status = SUCCESS;
```

## typedef

`typedef` creates an alias for an existing type.

```c
typedef unsigned int uint;
```

Now:

```c
uint age = 20;
```

## typedef with Structure

```c
typedef struct {
    char name[50];
    int age;
} Student;
```

Then:

```c
Student student1;
```

## Why Use typedef?

It can make complex declarations easier to read.

## Practice

1. Create an enum for days of the week.
2. Create an enum for traffic-light states.
3. Create a typedef for a structure.