# Arrays in C

An array stores multiple values of the same type in contiguous memory locations.

## Declaring an Array

```c
int numbers[5];
```

## Initializing an Array

```c
int numbers[5] = {10, 20, 30, 40, 50};
```

## Accessing Elements

Array indexing starts from `0`.

```c
printf("%d", numbers[0]);
```

Output:

```text
10
```

## Traversing an Array

```c
int numbers[] = {10, 20, 30, 40, 50};

for (int i = 0; i < 5; i++) {
    printf("%d\n", numbers[i]);
}
```

## Two-Dimensional Array

A two-dimensional array can represent a matrix.

```c
int matrix[2][3] = {
    {1, 2, 3},
    {4, 5, 6}
};
```

Access:

```c
printf("%d", matrix[1][2]);
```

Output:

```text
6
```

## Array Size

For an actual array object in the same scope, you can calculate the number of elements using:

```c
int numbers[] = {10, 20, 30};

size_t count = sizeof(numbers) / sizeof(numbers[0]);
```

## Important Point

> C does not automatically perform bounds checking on arrays. Accessing outside an array's valid range causes undefined behavior.

## Practice

1. Find the largest element in an array.
2. Find the smallest element.
3. Calculate the sum of all elements.
4. Reverse an array.
5. Search for an element.