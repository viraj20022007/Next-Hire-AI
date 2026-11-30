# Structures and Unions in C

## Structures

A structure groups related variables of different types under one name.

## Defining a Structure

```c
struct Student {
    char name[50];
    int age;
    float marks;
};
```

## Creating a Structure Variable

```c
struct Student student1;
```

## Initialization

```c
struct Student student1 = {
    "Sahil",
    20,
    85.5f
};
```

## Accessing Members

The dot operator `.` is used to access members.

```c
printf("%s\n", student1.name);
printf("%d\n", student1.age);
printf("%.2f\n", student1.marks);
```

## Pointer to Structure

The arrow operator `->` is used when accessing members through a pointer.

```c
struct Student *ptr = &student1;

printf("%d", ptr->age);
```

## Array of Structures

```c
struct Student students[3];
```

## Union

A union stores different members in the same memory location.

```c
union Data {
    int number;
    float decimal;
    char character;
};
```

Only one member's stored value should be considered active at a time.

## Structure vs Union

| Structure | Union |
|---|---|
| Members have separate storage | Members share storage |
| Multiple members can hold values simultaneously | One member is typically used at a time |
| Size is related to all members and alignment | Size is related to its largest member and alignment |

## Practice

1. Create a `Book` structure.
2. Store details of five students.
3. Create a union containing an integer and a float.