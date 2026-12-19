/* Offline decompression with the established UCL bounds-checked NRV2B API. */
#include <ucl/ucl.h>
#include <stdio.h>
#include <stdlib.h>
#include <errno.h>
#include <limits.h>
static unsigned long number(const char *text) {
    char *end; errno = 0;
    unsigned long value = strtoul(text, &end, 10);
    if (errno || !*text || *end || *text == '-') exit(2);
    return value;
}
int main(int argc, char **argv) {
    if (argc != 6 || ucl_init() != UCL_E_OK) return 2;
    unsigned long offset = number(argv[2]), size = number(argv[3]), capacity = number(argv[4]);
    if (!size || !capacity || size > 64*1024*1024 || capacity > 64*1024*1024 || offset > LONG_MAX) return 2;
    FILE *input = fopen(argv[1], "rb");
    if (!input) return 3;
    unsigned char *source = malloc(size), *output = malloc(capacity);
    if (!source || !output) return 3;
    if (fseek(input, (long)offset, SEEK_SET) || fread(source, 1, size, input) != size) return 3;
    fclose(input);
    ucl_uint length = (ucl_uint)capacity;
    int result = ucl_nrv2b_decompress_safe_8(source, (ucl_uint)size, output, &length, NULL);
    if (result != UCL_E_OK || length != capacity) {
        fprintf(stderr, "Invalid NRV2B segment: result=%d, size=%lu, expected=%lu\n", result, (unsigned long)length, capacity);
        return 4;
    }
    FILE *destination = fopen(argv[5], "wbx");
    if (!destination) return 3;
    if (fwrite(output, 1, length, destination) != length || fclose(destination)) return 3;
    free(source); free(output);
    return 0;
}
