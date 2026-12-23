select
    review_id,
    order_id,
    cast(review_score as int) as review_score,
    review_comment_title,
    review_comment_message,
    cast(review_creation_date as timestamp_ntz) as review_creation_date,
    cast(review_answer_timestamp as timestamp_ntz) as review_answer_timestamp
from {{ source('bronze', 'bronze_order_reviews') }}
