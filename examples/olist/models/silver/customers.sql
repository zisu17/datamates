select
    customer_id,
    customer_unique_id,
    -- 원본(SQLite 사본)이 정수라 앞자리 0 이 빠져 있다. 첫 이관은 그대로 옮긴다.
    cast(customer_zip_code_prefix as int) as customer_zip_code_prefix,
    customer_city,
    customer_state
from {{ source('bronze', 'bronze_customers') }}
